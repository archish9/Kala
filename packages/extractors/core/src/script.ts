import { parse, parseExpression, type ParserPlugin } from '@babel/parser'
import type { NodePath } from '@babel/traverse'
import type {
  HandlerFact, ImportRec, ScriptFacts, StyleWrite, Listener
} from '@kala/kernel/ir/types.js'
import type { Degraded } from '@kala/kernel/engine/rule-types.js'
import {
  traverse, unwrap, isFunction, isMember, isCall, propName, literal,
  handlerFromNode, handlerFromFunction, unresolvedHandler,
  type AnyNode, type FnTable
} from './script-handlers.js'
import { joinScriptBlocks, type ScriptBlock } from './template.js'

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Script-side facts for one script source, shared by every extractor so React,
 * Vue, Svelte and HTML report identical imports, handlers, style writes and
 * listeners.
 */
export type ScriptContext = {
  imports: ImportRec[]
  script: ScriptFacts
  /** SCRIPT_PARSE_FAILED on a syntax error; never throws. */
  degraded: Degraded[]
  /** Handler from an expression's source, e.g. "e => e.key === 'Escape' && close()" or "onKey". */
  handlerFromExpression(src: string, event: string): HandlerFact
  /**
   * Handler from statement source, e.g. HTML onclick="dialog.close(); return false".
   * `param` names the implicit event: `event` in HTML, `$event` in a Vue template.
   */
  handlerFromStatements(src: string, event: string, param?: string): HandlerFact
}

export type AnalyzeOptions = {
  /** Added to every recorded line: where this source starts in its file, minus one. */
  lineOffset: number
  /** 'script' for a classic (non-module) HTML <script>: sloppy-mode syntax is legal there. */
  sourceType?: 'module' | 'script'
}

const PLUGINS: ParserPlugin[] = ['typescript', 'jsx']
/**
 * Retried when the first parse is fatal: `<HTMLElement>x` assertions only parse
 * without `jsx`, and decorators (`@Component`) need a decorators plugin.
 */
const TS_FALLBACK_PLUGINS: ParserPlugin[] = ['typescript', 'decorators-legacy']

/** Hooks whose first argument is the function that actually runs. */
const WRAPPING_HOOKS = new Set(['useCallback', 'useEvent', 'useEffectEvent'])

const makeContext = (
  imports: ImportRec[], script: ScriptFacts, degraded: Degraded[], table: FnTable
): ScriptContext => ({
  imports,
  script,
  degraded,
  // Unparseable handler source is unresolved, never a throw.
  handlerFromExpression(src, event) {
    try {
      return handlerFromNode(parseExpression(src, { plugins: PLUGINS }), event, table)
    } catch {
      return unresolvedHandler(event)
    }
  },
  handlerFromStatements(src, event, param = 'event') {
    try {
      const fn: AnyNode = parse(`function __h(${param}){\n${src}\n}`, {
        sourceType: 'module', plugins: PLUGINS
      }).program.body[0]
      return handlerFromFunction(fn, event, 0, table)
    } catch {
      return unresolvedHandler(event)
    }
  }
})

export const emptyScriptContext = (): ScriptContext =>
  makeContext([], { styleWrites: [], listeners: [] }, [], new Map())

/** `document.body` → body, `document.documentElement` → html, anything else → other. */
const elementTarget = (n: AnyNode): StyleWrite['target'] => {
  n = unwrap(n)
  if (!isMember(n) || unwrap(n.object)?.type !== 'Identifier'
    || unwrap(n.object).name !== 'document') return 'other'
  const name = propName(n)
  return name === 'body' ? 'body' : name === 'documentElement' ? 'html' : 'other'
}

/** The element whose `.style` this is, or null when `n` is not `<el>.style`. */
const styleOwner = (n: AnyNode): AnyNode | null => {
  n = unwrap(n)
  return isMember(n) && propName(n) === 'style' ? n.object : null
}

/** CSS spelling: `overflowY` → `overflow-y`; custom properties pass through. */
const cssProp = (p: string): string =>
  p.startsWith('--') ? p : p.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)

const valueOf = (n: AnyNode): string | null => {
  const v = literal(n)
  return v === undefined ? null : String(v)
}

/** Literal results a value can take: `open ? 'hidden' : ''` → both. */
const branchLiterals = (n: AnyNode, out: string[]): void => {
  n = unwrap(n)
  if (n?.type === 'ConditionalExpression') {
    branchLiterals(n.consequent, out)
    branchLiterals(n.alternate, out)
  } else if (n?.type === 'LogicalExpression') {
    branchLiterals(n.left, out)
    branchLiterals(n.right, out)
  } else {
    const v = valueOf(n)
    if (v !== null && !out.includes(v)) out.push(v)
  }
}

/**
 * Every value a style write may store: one per distinct literal branch of a
 * conditional or logical expression, else the single literal, else null.
 */
const valuesOf = (n: AnyNode): Array<string | null> => {
  const out: string[] = []
  branchLiterals(n, out)
  return out.length > 0 ? out : [null]
}

const listenerTarget = (n: AnyNode): Listener['target'] => {
  n = unwrap(n)
  if (n?.type !== 'Identifier') return 'other'
  return n.name === 'document' ? 'document' : n.name === 'window' ? 'window' : 'other'
}

const failed = (detail: string, recovered = false): Degraded => ({
  code: 'SCRIPT_PARSE_FAILED',
  detail,
  impact: recovered
    ? 'the script parsed only with error recovery; its imports, style writes, '
      + 'listeners and handlers may be incomplete'
    : 'imports, style writes and listeners in this script were not analysed; '
      + 'handler references into it are unresolved'
})

/** Contexts whose parse failed outright (no facts), as opposed to a recovered parse. */
const fatal = new WeakSet<ScriptContext>()

const failedContext = (err: unknown): ScriptContext => {
  const empty = emptyScriptContext()
  empty.degraded.push(failed(err instanceof Error ? err.message : String(err)))
  fatal.add(empty)
  return empty
}

const parseScript = (code: string, opts: AnalyzeOptions): AnyNode => {
  const sourceType = opts.sourceType ?? 'module'
  try {
    return parse(code, { sourceType, plugins: PLUGINS, errorRecovery: true })
  } catch (err) {
    // TS-only syntax the jsx plugin cannot accept; one retry, else the first error.
    if (!/<[A-Za-z_$][\w$.]*(<[^>]*>)?(\[\])*>|(^|\s)@[A-Za-z_$]/m.test(code)) throw err
    try {
      return parse(code, { sourceType, plugins: TS_FALLBACK_PLUGINS, errorRecovery: true })
    } catch {
      throw err
    }
  }
}

export const analyzeScript = (code: string, opts: AnalyzeOptions): ScriptContext => {
  try {
    return analyze(code, opts)
  } catch (err) {
    // A parse error, or a walk over a partially recovered AST that threw.
    return failedContext(err)
  }
}

/** True when `code` parses with no errors at all, recovered or fatal. */
const parsesCleanly = (code: string, opts: AnalyzeOptions): boolean => {
  try {
    return (parseScript(code, opts).errors ?? []).length === 0
  } catch {
    return false
  }
}

/**
 * Several script blocks analysed as one source on their real file lines (one
 * function table, `lineOffset: 0`). Blocks that are separate scopes at runtime
 * (Vue `<script>` + `<script setup>`, Svelte module + instance, two HTML module
 * scripts) may each import the same name, which the joined source reports as a
 * redeclaration. When every block parses cleanly on its own, such a recovered
 * error came from the join alone and is dropped; facts always come from the join.
 */
export const analyzeScriptBlocks = (
  blocks: ScriptBlock[], opts: Omit<AnalyzeOptions, 'lineOffset'> = {}
): ScriptContext => {
  const at0: AnalyzeOptions = { ...opts, lineOffset: 0 }
  const ctx = analyzeScript(joinScriptBlocks(blocks), at0)
  if (blocks.length < 2 || ctx.degraded.length === 0 || fatal.has(ctx)) return ctx
  if (!blocks.every(b => parsesCleanly(b.content, at0))) return ctx
  return { ...ctx, degraded: [] }
}

const analyze = (code: string, opts: AnalyzeOptions): ScriptContext => {
  const ast: AnyNode = parseScript(code, opts)

  // errorRecovery yields a usable AST for recoverable errors; keep its facts
  // but still say the script did not parse cleanly.
  const degraded: Degraded[] = (ast.errors ?? []).slice(0, 1)
    .map((e: Error) => failed(e.message, true))

  const lineOf = (n: AnyNode): number => (n.loc?.start.line ?? 1) + opts.lineOffset
  const imports: ImportRec[] = []
  const styleWrites: StyleWrite[] = []
  const table: FnTable = new Map()
  const declared = new Map<string, number>()
  const pendingListeners: Array<{ target: Listener['target']; event: string; fn: AnyNode; line: number }> = []

  /** Counts every declaration of `name`; registers it when the value is a function. */
  const define = (name: string, fn: AnyNode): void => {
    declared.set(name, (declared.get(name) ?? 0) + 1)
    fn = unwrap(fn)
    if (isCall(fn) && unwrap(fn.callee)?.type === 'Identifier'
      && WRAPPING_HOOKS.has(unwrap(fn.callee).name)) fn = unwrap(fn.arguments[0])
    if (isFunction(fn) && !table.has(name)) table.set(name, fn)
  }
  const importAt = (from: AnyNode, n: AnyNode): void => {
    const v = literal(from)
    if (typeof v === 'string') imports.push({ name: '*', from: v, line: lineOf(n) })
  }
  /** One StyleWrite per value `valueNode` can take, all on the same target, prop and line. */
  const write = (target: StyleWrite['target'], prop: string, valueNode: AnyNode, n: AnyNode) => {
    for (const value of valuesOf(valueNode)) {
      styleWrites.push({ target, prop: cssProp(prop), value, line: lineOf(n) })
    }
  }

  // noScope: scope tracking is unused here, and it throws on errors the parser
  // recovered from (`let x; let x`), which would break "never throws".
  traverse(ast, {
    noScope: true,
    ImportDeclaration(path: NodePath<any>) {
      const n = path.node
      if (n.importKind === 'type') return
      if (n.specifiers.length === 0) { importAt(n.source, n); return }
      for (const s of n.specifiers) {
        if (s.importKind === 'type') continue
        imports.push({ name: s.local.name, from: n.source.value, line: lineOf(n) })
      }
    },
    FunctionDeclaration(path: NodePath<any>) {
      if (path.node.id) define(path.node.id.name, path.node)
    },
    VariableDeclarator(path: NodePath<any>) {
      const n = path.node
      if (n.id.type === 'Identifier') define(n.id.name, n.init)
    },
    ObjectProperty(path: NodePath<any>) {
      // Vue Options API: `methods: { onKey(e) { … }, close: () => … }`
      const n = path.node
      if (n.computed || n.key.type !== 'Identifier' || n.key.name !== 'methods'
        || n.value.type !== 'ObjectExpression') return
      for (const m of n.value.properties) {
        if (m.computed || m.key?.type !== 'Identifier') continue
        if (m.type === 'ObjectMethod') define(m.key.name, m)
        // `methods: { onKey }` points at a declaration counted elsewhere.
        else if (m.type === 'ObjectProperty' && isFunction(unwrap(m.value))) define(m.key.name, m.value)
      }
    },
    AssignmentExpression(path: NodePath<any>) {
      // document.body.style.overflow = 'hidden'
      const left = unwrap(path.node.left)
      if (!isMember(left)) return
      const owner = styleOwner(left.object)
      const prop = propName(left)
      if (owner === null || prop === null) return
      write(elementTarget(owner), prop, path.node.right, path.node)
    },
    'CallExpression|OptionalCallExpression'(path: NodePath<any>) {
      const n = path.node
      const callee = unwrap(n.callee)
      const args = n.arguments
      if (callee.type === 'Import') { importAt(args[0], n); return }
      if (callee.type === 'Identifier') {
        if (callee.name === 'require') importAt(args[0], n)
        return
      }
      if (!isMember(callee)) return
      const method = propName(callee)
      const obj = unwrap(callee.object)

      if (method === 'assign' && obj.type === 'Identifier' && obj.name === 'Object') {
        // Object.assign(document.body.style, { overflow: 'hidden' })
        const owner = styleOwner(args[0])
        const props = unwrap(args[1])
        if (owner === null || props?.type !== 'ObjectExpression') return
        for (const p of props.properties) {
          if (p.type !== 'ObjectProperty' || p.computed) continue
          const key = p.key.type === 'Identifier' ? p.key.name : literal(p.key)
          if (typeof key === 'string') write(elementTarget(owner), key, p.value, n)
        }
      } else if (method === 'setProperty') {
        // document.body.style.setProperty('overflow', 'hidden')
        const owner = styleOwner(obj)
        const prop = literal(args[0])
        if (owner !== null && typeof prop === 'string') {
          write(elementTarget(owner), prop, args[1], n)
        }
      } else if ((method === 'add' || method === 'toggle')
        && isMember(obj) && propName(obj) === 'classList') {
        // document.body.classList.add('modal-open'); toggle's 2nd arg is a flag
        const classes = method === 'add' ? args : args.slice(0, 1)
        for (const a of classes) {
          styleWrites.push({ target: elementTarget(obj.object), prop: 'class', value: valueOf(a), line: lineOf(n) })
        }
      } else if (method === 'addEventListener' && args.length >= 2) {
        const event = literal(args[0])
        if (typeof event !== 'string') return
        pendingListeners.push({
          target: listenerTarget(obj), event: event.toLowerCase(), fn: args[1], line: lineOf(n)
        })
      }
    }
  })

  // A name declared twice (two components each with `const onKey`) is
  // ambiguous: never followed, whichever declaration is the function.
  for (const name of table.keys()) {
    if ((declared.get(name) ?? 0) > 1) table.set(name, null)
  }

  // Listeners resolve after the walk: a handler may be declared below its use.
  const listeners: Listener[] = pendingListeners.map(l => ({
    target: l.target, handler: handlerFromNode(l.fn, l.event, table), line: l.line
  }))

  return makeContext(imports, { styleWrites, listeners }, degraded, table)
}
