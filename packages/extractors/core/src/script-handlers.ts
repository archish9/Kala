import _traverse from '@babel/traverse'
import type { NodePath } from '@babel/traverse'
import type { HandlerFact } from '@kala/kernel/ir/types.js'

// @babel/traverse ships CJS. Under ESM the callable sits on `.default`, but the
// types resolve the default import to the module namespace, so the callable type
// is pinned explicitly (same workaround as @kala/extractor-react).
type TraverseFn = typeof import('@babel/traverse').default
export const traverse = ((_traverse as unknown as { default?: TraverseFn }).default
  ?? _traverse) as unknown as TraverseFn

// The AST is typed loosely on purpose, as in @kala/extractor-react: naming
// @babel/types pulls a second copy of its declarations into the build.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type AnyNode = any

/**
 * Same-file functions a handler reference can resolve to, by name. `null` marks
 * a name declared more than once in the file (two components each with an
 * `onKey`): which one a reference means is unknowable here, so it is never
 * followed — wrong-but-confident facts are worse than unresolved ones.
 */
export type FnTable = Map<string, AnyNode | null>

/** The handler expression is level 0; each hop into a named function is one level. */
const MAX_DEPTH = 2
const KEY_PROPS = new Set(['key', 'code', 'keyCode', 'which'])
const TS_WRAPPERS = new Set([
  'TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression',
  'TSTypeAssertion', 'ParenthesizedExpression'
])
const FUNCTION_TYPES = new Set([
  'ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration',
  'ObjectMethod', 'ClassMethod'
])
const EQUALITY = new Set(['===', '==', '!==', '!='])

export const unwrap = (n: AnyNode): AnyNode => {
  while (n && TS_WRAPPERS.has(n.type)) n = n.expression
  return n
}
export const isFunction = (n: AnyNode): boolean => !!n && FUNCTION_TYPES.has(n.type)
export const isMember = (n: AnyNode): boolean =>
  n?.type === 'MemberExpression' || n?.type === 'OptionalMemberExpression'
export const isCall = (n: AnyNode): boolean =>
  n?.type === 'CallExpression' || n?.type === 'OptionalCallExpression'

/** `a.b` / `a['b']` → `b`; anything computed from a non-literal → null. */
export const propName = (m: AnyNode): string | null => {
  const p = m.property
  if (!m.computed && p.type === 'Identifier') return p.name
  if (p.type === 'StringLiteral') return p.value
  return null
}

/** A statically known literal value, or undefined. */
export const literal = (n: AnyNode): string | number | undefined => {
  n = unwrap(n)
  if (n?.type === 'StringLiteral' || n?.type === 'NumericLiteral') return n.value
  if (n?.type === 'TemplateLiteral' && n.expressions.length === 0) {
    return n.quasis[0]?.value.cooked ?? ''
  }
  return undefined
}

const normaliseKey = (v: string | number | undefined): string | null => {
  if (typeof v === 'number') return v === 27 ? 'Escape' : v === 13 ? 'Enter' : null
  if (v === undefined || v === '') return null
  return v === 'Esc' ? 'Escape' : v
}

type Ctx = { params: Set<string>; keyVars: Set<string> }
type Acc = { keys: string[]; calls: string[]; reads: string[]; writes: string[] }

const push = (list: string[], v: string | null): void => {
  if (v !== null && !list.includes(v)) list.push(v)
}

const isParam = (n: AnyNode, ctx: Ctx): boolean =>
  n?.type === 'Identifier' && ctx.params.has(n.name)

/** `e.key|code|keyCode|which`, `e.nativeEvent.key`, or a variable that holds the key. */
const isKeyAccess = (n: AnyNode, ctx: Ctx): boolean => {
  n = unwrap(n)
  if (n?.type === 'Identifier') return ctx.keyVars.has(n.name)
  if (!isMember(n) || !KEY_PROPS.has(propName(n) ?? '')) return false
  const obj = unwrap(n.object)
  if (isParam(obj, ctx)) return true
  return isMember(obj) && propName(obj) === 'nativeEvent' && isParam(unwrap(obj.object), ctx)
}

/** Binds a parameter that receives the event (or the key) into the context. */
const bindParam = (p: AnyNode, kind: 'event' | 'key', ctx: Ctx, acc: Acc): void => {
  if (p?.type === 'AssignmentPattern') p = p.left
  if (p?.type === 'Identifier') {
    (kind === 'event' ? ctx.params : ctx.keyVars).add(p.name)
    return
  }
  if (kind !== 'event' || p?.type !== 'ObjectPattern') return
  for (const prop of p.properties) {
    if (prop.type !== 'ObjectProperty' || prop.computed) continue
    const name = prop.key.type === 'Identifier' ? prop.key.name : null
    if (name === null) continue
    push(acc.reads, name)
    const local = prop.value.type === 'AssignmentPattern' ? prop.value.left : prop.value
    if (KEY_PROPS.has(name) && local.type === 'Identifier') ctx.keyVars.add(local.name)
  }
}

/** `x = …` → x; `a.b.c = …` → a; `this.isOpen = …` → isOpen. */
const writeTarget = (n: AnyNode): string | null => {
  n = unwrap(n)
  if (n?.type === 'Identifier') return n.name
  if (!isMember(n)) return null
  let m = n
  while (isMember(unwrap(m.object))) m = unwrap(m.object)
  const root = unwrap(m.object)
  if (root.type === 'ThisExpression') return propName(m)
  return root.type === 'Identifier' ? root.name : null
}

const calleeName = (callee: AnyNode): string | null => {
  callee = unwrap(callee)
  if (callee?.type === 'Identifier') return callee.name
  return isMember(callee) ? propName(callee) : null
}

/** A same-file function a call targets: `fn(…)` or `this.fn(…)`; null when ambiguous. */
const calleeFn = (callee: AnyNode, table: FnTable): AnyNode | null | undefined => {
  callee = unwrap(callee)
  if (callee?.type === 'Identifier') return table.get(callee.name)
  if (isMember(callee) && unwrap(callee.object)?.type === 'ThisExpression') {
    const name = propName(callee)
    return name === null ? undefined : table.get(name)
  }
  return undefined
}

type Follow = { fn: AnyNode; bindings: Array<{ index: number; kind: 'event' | 'key' }> }

/** Per-handler walk state: functions already analysed, and whether a needed hop was ambiguous. */
type Run = { visited: Set<AnyNode>; ambiguous: boolean }
const newRun = (): Run => ({ visited: new Set(), ambiguous: false })

const analyseFn = (
  fn: AnyNode, ctx: Ctx, depth: number, run: Run, table: FnTable, acc: Acc
): void => {
  const { visited } = run
  visited.add(fn)
  const follows: Follow[] = []

  traverse(fn, {
    noScope: true,
    enter(path: NodePath<any>) {
      const n = path.node
      switch (n.type) {
        case 'BinaryExpression': {
          if (!EQUALITY.has(n.operator)) return
          if (isKeyAccess(n.left, ctx)) push(acc.keys, normaliseKey(literal(n.right)))
          else if (isKeyAccess(n.right, ctx)) push(acc.keys, normaliseKey(literal(n.left)))
          return
        }
        case 'SwitchStatement': {
          if (!isKeyAccess(n.discriminant, ctx)) return
          for (const c of n.cases) if (c.test) push(acc.keys, normaliseKey(literal(c.test)))
          return
        }
        case 'VariableDeclarator': {
          // const k = e.key  /  const { key } = e  — the key lives on in a local.
          const init = unwrap(n.init)
          if (n.id.type === 'Identifier' && isKeyAccess(init, ctx)) ctx.keyVars.add(n.id.name)
          else if (n.id.type === 'ObjectPattern' && (isParam(init, ctx) || (isMember(init)
            && propName(init) === 'nativeEvent' && isParam(unwrap(init.object), ctx)))) {
            bindParam(n.id, 'event', ctx, acc)
          }
          return
        }
        case 'AssignmentExpression':
          push(acc.writes, writeTarget(n.left))
          return
        case 'UpdateExpression':
          push(acc.writes, writeTarget(n.argument))
          return
        case 'MemberExpression':
        case 'OptionalMemberExpression': {
          const parent = path.parent as AnyNode
          if (isCall(parent) && parent.callee === n) return // a call, not a read
          const obj = unwrap(n.object)
          const name = propName(n)
          if (isParam(obj, ctx)) {
            if (name === 'nativeEvent' && isMember(parent) && parent.object === n) return
            push(acc.reads, name)
          } else if (isMember(obj) && propName(obj) === 'nativeEvent'
            && isParam(unwrap(obj.object), ctx)) {
            push(acc.reads, name)
          }
          return
        }
        case 'CallExpression':
        case 'OptionalCallExpression': {
          push(acc.calls, calleeName(n.callee))
          // ['Escape', 'Esc'].includes(e.key)
          const callee = unwrap(n.callee)
          if (isMember(callee) && propName(callee) === 'includes'
            && unwrap(callee.object)?.type === 'ArrayExpression'
            && isKeyAccess(n.arguments[0], ctx)) {
            for (const el of unwrap(callee.object).elements) push(acc.keys, normaliseKey(literal(el)))
          }
          if (depth >= MAX_DEPTH) return
          const target = calleeFn(n.callee, table)
          if (target === undefined || visited.has(target)) return
          const bindings: Follow['bindings'] = []
          n.arguments.forEach((arg: AnyNode, index: number) => {
            if (isParam(unwrap(arg), ctx)) bindings.push({ index, kind: 'event' })
            else if (isKeyAccess(arg, ctx)) bindings.push({ index, kind: 'key' })
          })
          if (bindings.length === 0) return
          // The event goes to a function we cannot pin down: the facts would be partial.
          if (target === null) run.ambiguous = true
          else follows.push({ fn: target, bindings })
          return
        }
      }
    }
  })

  // Delegates merge after the caller's own facts, so first-seen order reads
  // outside-in.
  for (const { fn: target, bindings } of follows) {
    if (visited.has(target)) continue
    const inner: Ctx = { params: new Set(), keyVars: new Set() }
    for (const { index, kind } of bindings) bindParam(target.params[index], kind, inner, acc)
    analyseFn(target, inner, depth + 1, run, table, acc)
  }
}

const emptyAcc = (): Acc => ({ keys: [], calls: [], reads: [], writes: [] })

export const unresolvedHandler = (event: string): HandlerFact => ({
  event, keys: [], calls: [], reads: [], writes: [], resolved: false
})

const finish = (event: string, acc: Acc, run: Run): HandlerFact =>
  run.ambiguous ? unresolvedHandler(event) : { event, ...acc, resolved: true }

/** Analyses a function as a handler whose first parameter is the event. */
export const handlerFromFunction = (
  fn: AnyNode, event: string, depth: number, table: FnTable
): HandlerFact => {
  const acc = emptyAcc()
  const ctx: Ctx = { params: new Set(), keyVars: new Set() }
  bindParam(fn.params[0], 'event', ctx, acc)
  const run = newRun()
  analyseFn(fn, ctx, depth, run, table, acc)
  return finish(event, acc, run)
}

/** A value that names a handler rather than running code: `onKey`, `props.onClose`, `null`. */
const isRefLike = (n: AnyNode): boolean => {
  n = unwrap(n)
  return n?.type === 'Identifier' || isMember(n) || n?.type === 'NullLiteral' || isFunction(n)
}

/** `open ? close : undefined`, `enabled && onKey`, `props.onKey ?? noop` — picked at runtime. */
const isDynamicRef = (n: AnyNode): boolean =>
  (n.type === 'ConditionalExpression' && isRefLike(n.consequent) && isRefLike(n.alternate))
  || (n.type === 'LogicalExpression' && isRefLike(n.right))

/**
 * Handler facts for an expression node:
 * - an inline function → its body (level 0);
 * - a reference (`onKey`, `this.onKey`) → the same-file function (level 1),
 *   otherwise unresolved — an imported, ambiguous or dynamic reference cannot be
 *   followed (so is a reference picked at runtime, `open ? close : undefined`);
 * - any other expression (`open = false`, `onKey($event)`) → an inline handler
 *   statement whose implicit event is `$event` (Vue) or `event` (HTML).
 */
export const handlerFromNode = (node: AnyNode, event: string, table: FnTable): HandlerFact => {
  const n = unwrap(node)
  if (!n || isDynamicRef(n)) return unresolvedHandler(event)
  if (isFunction(n)) return handlerFromFunction(n, event, 0, table)
  if (n.type === 'Identifier' || isMember(n)) {
    const fn = calleeFn(n, table)
    return fn ? handlerFromFunction(fn, event, 1, table) : unresolvedHandler(event)
  }
  const acc = emptyAcc()
  const ctx: Ctx = { params: new Set(['$event', 'event']), keyVars: new Set() }
  // A synthetic wrapper so the traversal visits the expression itself.
  const wrapper = { type: 'ArrowFunctionExpression', params: [], body: n }
  const run = newRun()
  analyseFn(wrapper, ctx, 0, run, table, acc)
  return finish(event, acc, run)
}
