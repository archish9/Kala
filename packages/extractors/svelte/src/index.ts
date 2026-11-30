import { parse } from 'svelte/compiler'
import {
  resolveTailwindClasses, parseInlineStyle, parseStyleSheet,
  declsToStyleFacts, rulesFor, mergeFacts, analyzeScript, emptyScriptContext,
  boundAttr, joinScriptBlocks, readsTarget,
  type ElementKey, type CssRule, type ScriptBlock, type ScriptContext
} from '@kala/extractor-core'
import {
  makeNode, emptyStyleFacts, type AttrValue, type HandlerFact, type IRDoc,
  type IRNode, type Listener, type StyleFacts
} from '@kala/kernel/ir/types.js'
import { known, unknown, type Fact } from '@kala/kernel/ir/fact.js'

const allUnknown = (): StyleFacts => {
  const s = emptyStyleFacts()
  const u = () => unknown('dynamic-expression')
  s.space.padding = u(); s.space.margin = u(); s.space.gap = u()
  s.type.size = u(); s.type.weight = u(); s.type.leading = u()
  s.type.tracking = u(); s.type.family = u()
  s.color.fg = u(); s.color.bg = u(); s.color.border = u()
  s.shape.radius = u(); s.shape.borderWidth = u(); s.shape.shadow = u()
  return s
}

const uncertainFacts = (raw: string[]): StyleFacts => {
  const s = emptyStyleFacts()
  s.raw = raw
  const u = () => unknown('external-stylesheet')
  s.space.padding = u(); s.space.gap = u()
  s.type.size = u(); s.type.weight = u()
  s.color.fg = u(); s.color.bg = u(); s.color.border = u()
  s.shape.radius = u(); s.shape.borderWidth = u()
  return s
}

type AttrRead = { value: string | null; dynamic: boolean }

/* eslint-disable @typescript-eslint/no-explicit-any */
const readAttr = (node: any, name: string): AttrRead => {
  const attr = (node.attributes ?? []).find((a: any) => a.name === name)
  if (!attr) return { value: null, dynamic: false }

  const v = attr.value
  if (v === true) return { value: null, dynamic: false }

  if (Array.isArray(v)) {
    if (v.every((p: any) => p.type === 'Text')) {
      return { value: v.map((p: any) => p.data).join(''), dynamic: false }
    }
    return { value: null, dynamic: true }
  }

  // A bare ExpressionTag, e.g. class={tone}.
  return { value: null, dynamic: true }
}

/** The static value of an ESTree literal expression, else undefined. */
const literalOf = (e: any): string | boolean | undefined => {
  if (e?.type === 'Literal' && (typeof e.value === 'string' || typeof e.value === 'boolean')) {
    return e.value
  }
  if (e?.type === 'TemplateLiteral' && e.expressions.length === 0) {
    return e.quasis.map((q: any) => q.value.cooked ?? '').join('')
  }
  return undefined
}

/** Directives that bind something other than a DOM attribute. */
const NOT_ATTR_BINDINGS = new Set(['this', 'group'])

const collectAttrs = (node: any, source: string, ctx: ScriptContext) => {
  const attrs: Record<string, Fact<AttrValue>> = {}
  const handlers: HandlerFact[] = []
  let attrsOpen = false
  const src = (n: any): string => source.slice(n.start, n.end)
  for (const a of node.attributes ?? []) {
    if (a.type === 'SpreadAttribute') { attrsOpen = true; continue }
    if (a.type === 'OnDirective') {
      // Svelte 4 `on:keydown={…}`; a bare `on:click` only forwards the event.
      if (!a.expression) continue
      const h = ctx.handlerFromExpression(src(a.expression), a.name.toLowerCase())
      if ((a.modifiers ?? []).includes('self')) readsTarget(h)
      handlers.push(h)
      continue
    }
    if (a.type === 'BindDirective') {
      // `bind:open` keeps the attribute in sync with state: present, value unknown.
      if (!NOT_ATTR_BINDINGS.has(a.name)) attrs[a.name] = unknown('dynamic-expression')
      continue
    }
    if (a.type !== 'Attribute') continue

    const name: string = a.name
    const v = a.value
    const parts: any[] | null = Array.isArray(v) ? v : null
    const isStatic = parts !== null && parts.every(p => p.type === 'Text')
    const text = isStatic ? parts!.map(p => p.data).join('') : null
    // A lone `{expr}`, quoted or not.
    const tag = v?.type === 'ExpressionTag' ? v
      : parts?.length === 1 && parts[0].type === 'ExpressionTag' ? parts[0] : null

    if (/^on[a-z]/i.test(name)) {
      // Svelte 5 `onkeydown={…}`; a static string is a DOM inline handler.
      const event = name.slice(2).toLowerCase()
      if (tag) handlers.push(ctx.handlerFromExpression(src(tag.expression), event))
      else if (text !== null) handlers.push(ctx.handlerFromStatements(text, event))
      continue
    }

    const origin = { kind: 'attribute' as const, raw: src(a) }
    let fact: Fact<AttrValue> | null
    if (v === true) fact = known(true, origin)
    else if (text !== null) fact = known(text, origin)
    else if (tag) fact = boundAttr(name, literalOf(tag.expression), origin)
    else fact = unknown('dynamic-expression')
    if (fact !== null) attrs[name] = fact
  }
  return { attrs, handlers, attrsOpen }
}

type Body = { start: number; content: string }

/**
 * Every top-level `<script>` body by scanning the source, honouring quotes in
 * the opening tag (`generics="T extends Record<string, unknown>"`). Used only
 * when Svelte cannot parse the file; otherwise the AST gives exact offsets.
 */
const scanScriptBodies = (source: string): Body[] => {
  const bodies: Body[] = []
  const open = /<script(?=[\s>/])/gi
  let m: RegExpExecArray | null
  while ((m = open.exec(source)) !== null) {
    let i = m.index + m[0].length
    let quote: string | null = null
    for (; i < source.length; i++) {
      const c = source[i]!
      if (quote) { if (c === quote) quote = null }
      else if (c === '"' || c === "'") quote = c
      else if (c === '>') break
    }
    const start = i + 1
    const close = source.slice(start).search(/<\/script\s*>/i)
    if (i >= source.length || close < 0) break
    bodies.push({ start, content: source.slice(start, start + close) })
    open.lastIndex = start + close
  }
  return bodies
}

/** Instance and module script bodies from a parsed component, in file order. */
const astScriptBodies = (ast: any, source: string): Body[] =>
  [ast.module, ast.instance]
    .filter((s: any) => s?.content)
    .map((s: any) => ({
      start: s.content.start, content: source.slice(s.content.start, s.content.end)
    }))
    .sort((a, b) => a.start - b.start)

/** Line-start offsets, for turning a source offset into line/col. */
const lineStarts = (source: string): number[] => {
  const starts = [0]
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') starts.push(i + 1)
  return starts
}

const locAt = (starts: number[], offset: number): { line: number; col: number } => {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid]! <= offset) lo = mid
    else hi = mid - 1
  }
  return { line: lo + 1, col: offset - starts[lo]! }
}

/**
 * Svelte's parser throws on a syntax error inside `<script>`. The template is
 * still worth extracting, so on failure the script bodies are blanked (lines
 * kept) and the parse retried; a template error still throws the original.
 */
const parseComponent = (source: string): { ast: any; bodies: Body[]; scriptError: string | null } => {
  try {
    const ast = parse(source, { modern: true })
    return { ast, bodies: astScriptBodies(ast, source), scriptError: null }
  } catch (err) {
    const bodies = scanScriptBodies(source)
    if (bodies.length === 0) throw err
    let blanked = source
    for (const b of bodies) {
      blanked = blanked.slice(0, b.start) + b.content.replace(/[^\n]/g, ' ')
        + blanked.slice(b.start + b.content.length)
    }
    try {
      return {
        ast: parse(blanked, { modern: true }),
        bodies,
        scriptError: err instanceof Error ? err.message : String(err)
      }
    } catch {
      throw err
    }
  }
}

/** `<svelte:window onkeydown={…}>` and friends attach listeners, not element handlers. */
const LISTENER_TARGETS: Record<string, Listener['target']> = {
  SvelteWindow: 'window', SvelteDocument: 'document', SvelteBody: 'other'
}

export const extractSvelte = (source: string, file: string): IRDoc => {
  const { ast, bodies, scriptError } = parseComponent(source)
  const starts = lineStarts(source)
  const blocks: ScriptBlock[] = bodies.map(b => ({
    content: b.content, line: locAt(starts, b.start).line
  }))
  const ctx = blocks.length > 0
    ? analyzeScript(joinScriptBlocks(blocks), { lineOffset: 0 })
    : emptyScriptContext()
  const degraded = [...ctx.degraded]
  if (scriptError !== null && degraded.length === 0) {
    // Svelte rejected the script though Babel did not: still say so.
    degraded.push({
      code: 'SCRIPT_PARSE_FAILED', detail: scriptError,
      impact: 'the script failed to compile; its facts may be incomplete'
    })
  }
  const listeners: Listener[] = [...ctx.script.listeners]

  const sheet: CssRule[] = ast.css?.content?.styles
    ? parseStyleSheet(ast.css.content.styles).rules
    : []

  const nodes: IRNode[] = []
  let seq = 0

  // Blocks keep their markup in fragments: {#if} consequent/alternate, {#each}
  // body/fallback, {#await} pending/then/catch, {#key} and elements fragment.
  const FRAGMENTS = ['fragment', 'consequent', 'alternate', 'body', 'fallback', 'pending', 'then', 'catch']
  const childrenOf = (node: any): any[] => node?.type === 'Fragment'
    ? node.nodes ?? []
    : FRAGMENTS.flatMap(k => node?.[k]?.type === 'Fragment' ? node[k].nodes ?? [] : [])

  const walk = (node: any, parentId: string | null): void => {
    const listenerTarget = LISTENER_TARGETS[node?.type]
    if (listenerTarget) {
      const line = locAt(starts, node.start ?? 0).line
      for (const handler of collectAttrs(node, source, ctx).handlers) {
        listeners.push({ target: listenerTarget, handler, line })
      }
      return
    }
    const isElement = node?.type === 'RegularElement' || node?.type === 'Component'
    if (!isElement) {
      for (const child of childrenOf(node)) walk(child, parentId)
      return
    }

    const id = `n${++seq}`
    const tag = String(node.name ?? 'unknown')
    const cls = readAttr(node, 'class')
    const inline = readAttr(node, 'style')

    const key: ElementKey = {
      tag,
      classes: cls.value ? cls.value.split(/\s+/).filter(Boolean) : [],
      id: readAttr(node, 'id').value
    }

    const layers: StyleFacts[] = []

    if (sheet.length > 0) {
      const { certain, uncertain } = rulesFor(sheet, key)
      if (certain.length > 0) {
        layers.push(declsToStyleFacts(certain, { kind: 'stylesheet', raw: tag }))
      }
      if (uncertain.length > 0) {
        layers.push(uncertainFacts(uncertain.map(d => `${d.prop}: ${d.value}`)))
      }
    }

    if (cls.dynamic) layers.push(allUnknown())
    else if (cls.value) layers.push(resolveTailwindClasses(cls.value))

    if (inline.value) {
      layers.push(declsToStyleFacts(
        parseInlineStyle(inline.value), { kind: 'inline', raw: inline.value }
      ))
    }

    const textChild = childrenOf(node).find(
      (c: any) => c.type === 'Text' && String(c.data).trim().length > 0
    )

    const { attrs, handlers, attrsOpen } = collectAttrs(node, source, ctx)

    nodes.push(makeNode({
      id,
      name: tag,
      kind: /^[A-Z]/.test(tag) ? 'component' : 'element',
      parent: parentId,
      style: layers.length > 0 ? mergeFacts(layers) : emptyStyleFacts(),
      attrs,
      attrsOpen,
      handlers,
      text: textChild ? String(textChild.data).trim() : null,
      loc: locAt(starts, node.start ?? 0)
    }))

    if (parentId) {
      nodes.find(n => n.id === parentId)?.children.push(id)
    }

    for (const child of childrenOf(node)) walk(child, id)
  }

  for (const child of childrenOf(ast.fragment)) walk(child, null)

  return {
    file, framework: 'svelte', nodes, imports: ctx.imports, dataSources: [],
    script: {
      styleWrites: ctx.script.styleWrites,
      listeners: listeners.sort((a, b) => a.line - b.line)
    },
    degraded
  }
}
