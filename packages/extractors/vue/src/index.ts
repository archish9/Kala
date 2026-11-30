import { parse as parseSfc } from '@vue/compiler-sfc'
import {
  resolveTailwindClasses, parseInlineStyle, parseStyleSheet,
  declsToStyleFacts, rulesFor, mergeFacts, analyzeScript, emptyScriptContext,
  boundAttr, literalFromSource, joinScriptBlocks, readsTarget,
  type ElementKey, type CssRule, type ScriptContext
} from '@kala/extractor-core'
import {
  makeNode, emptyStyleFacts, type AttrValue, type HandlerFact, type IRDoc,
  type IRNode, type StyleFacts
} from '@kala/kernel/ir/types.js'
import { known, unknown, type Fact } from '@kala/kernel/ir/fact.js'

const ELEMENT = 1
const ATTR = 6
const DIRECTIVE = 7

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

/* eslint-disable @typescript-eslint/no-explicit-any */
const attrValue = (node: any, name: string): string | null => {
  const prop = (node.props ?? []).find(
    (p: any) => p.type === ATTR && p.name === name
  )
  return prop?.value?.content ?? null
}

const hasBoundClass = (node: any): boolean =>
  (node.props ?? []).some(
    (p: any) => p.type !== ATTR &&
      (p.arg?.content === 'class' || p.name === 'class')
  )

/** Vue consumes these itself; they never reach the DOM. */
const NOT_DOM = new Set(['key', 'ref'])

/** Key modifiers that filter a keyboard handler (`@keydown.esc`). */
const MODIFIER_KEYS: Record<string, string> = { esc: 'Escape', escape: 'Escape', enter: 'Enter' }

// Vue's own classification of a v-on value (compiler-core's fnExpRE /
// isMemberExpression): a function expression or a member path is called with
// the event; anything else is an inline statement run with `$event` in scope.
const FN_EXPRESSION =
  /^\s*(?:async\s*)?(?:\([^)]*?\)|[\w$]+)\s*(?::[^=]+)?=>|^\s*(?:async\s+)?function(?:\s+[\w$]+)?\s*\(/
const MEMBER_PATH = /^\s*[A-Za-z_$][\w$]*(?:\s*(?:\??\.\s*[A-Za-z_$][\w$]*|\[[^\]]+\]))*\s*$/

const modifierNames = (p: any): string[] =>
  (p.modifiers ?? []).map((m: any) => typeof m === 'string' ? m : String(m?.content ?? ''))

const handlerFor = (p: any, ctx: ScriptContext): HandlerFact | null => {
  const src: string | undefined = p.exp?.content
  if (!p.arg?.isStatic || !src?.trim()) return null
  const event = String(p.arg.content).toLowerCase()
  const h = FN_EXPRESSION.test(src) || MEMBER_PATH.test(src)
    ? ctx.handlerFromExpression(src, event)
    : ctx.handlerFromStatements(src, event, '$event')
  // The modifier is a template fact, true whatever the handler body does.
  for (const m of modifierNames(p)) {
    const key = MODIFIER_KEYS[m.toLowerCase()]
    if (key && !h.keys.includes(key)) h.keys.push(key)
    if (m === 'self') readsTarget(h)
  }
  return h
}

const collectAttrs = (node: any, ctx: ScriptContext) => {
  const attrs: Record<string, Fact<AttrValue>> = {}
  const handlers: HandlerFact[] = []
  let attrsOpen = false
  const set = (name: string, fact: Fact<AttrValue> | null): void => {
    // `class="a" :class="b"` merge at runtime: a bound part makes the whole unknown.
    if ((name === 'class' || name === 'style') && attrs[name]?.state === 'unknown') return
    if (fact === null) delete attrs[name]
    else attrs[name] = fact
  }
  for (const p of node.props ?? []) {
    const origin = { kind: 'attribute' as const, raw: String(p.loc?.source ?? '') }
    if (p.type === ATTR) {
      if (NOT_DOM.has(p.name)) continue
      set(p.name, known(p.value === undefined ? true : String(p.value.content), origin))
    } else if (p.type === DIRECTIVE && p.name === 'bind') {
      // v-bind="obj" / :[name]="…": which attributes is unknowable here.
      if (!p.arg || !p.arg.isStatic) { attrsOpen = true; continue }
      const name = String(p.arg.content)
      if (NOT_DOM.has(name)) continue
      const exp: string | undefined = p.exp?.content
      set(name, boundAttr(name, exp === undefined ? undefined : literalFromSource(exp), origin))
    } else if (p.type === DIRECTIVE && p.name === 'on') {
      const h = handlerFor(p, ctx)
      if (h) handlers.push(h)
    }
  }
  return { attrs, handlers, attrsOpen }
}

/** `<script>` and `<script setup>` as one source on their real file lines. */
const scriptContext = (descriptor: any): ScriptContext => {
  const blocks = [descriptor.script, descriptor.scriptSetup]
    .filter(Boolean)
    .sort((a: any, b: any) => a.loc.start.offset - b.loc.start.offset)
  if (blocks.length === 0) return emptyScriptContext()
  return analyzeScript(
    joinScriptBlocks(blocks.map((b: any) => ({ content: b.content, line: b.loc.start.line }))),
    { lineOffset: 0 }
  )
}

export const extractVue = (source: string, file: string): IRDoc => {
  const { descriptor } = parseSfc(source, { filename: file })
  const ctx = scriptContext(descriptor)

  const sheet: CssRule[] = descriptor.styles.flatMap(
    s => parseStyleSheet(s.content).rules
  )

  const nodes: IRNode[] = []
  let seq = 0

  const walk = (node: any, parentId: string | null): void => {
    if (!node || node.type !== ELEMENT) {
      for (const child of node?.children ?? []) walk(child, parentId)
      return
    }

    const id = `n${++seq}`
    const tag = String(node.tag ?? 'unknown')
    const className = attrValue(node, 'class')
    const inline = attrValue(node, 'style')

    const key: ElementKey = {
      tag,
      classes: className ? className.split(/\s+/).filter(Boolean) : [],
      id: attrValue(node, 'id')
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

    if (hasBoundClass(node)) layers.push(allUnknown())
    else if (className) layers.push(resolveTailwindClasses(className))

    if (inline) {
      layers.push(declsToStyleFacts(
        parseInlineStyle(inline), { kind: 'inline', raw: inline }
      ))
    }

    const textChild = (node.children ?? []).find(
      (c: any) => c.type === 2 && String(c.content).trim().length > 0
    )

    const { attrs, handlers, attrsOpen } = collectAttrs(node, ctx)

    nodes.push(makeNode({
      id,
      name: tag,
      kind: /^[A-Z]/.test(tag) ? 'component' : 'element',
      parent: parentId,
      style: layers.length > 0 ? mergeFacts(layers) : emptyStyleFacts(),
      attrs,
      attrsOpen,
      handlers,
      text: textChild ? String(textChild.content).trim() : null,
      loc: { line: node.loc?.start?.line ?? 1, col: node.loc?.start?.column ?? 0 }
    }))

    if (parentId) {
      nodes.find(n => n.id === parentId)?.children.push(id)
    }

    for (const child of node.children ?? []) walk(child, id)
  }

  const root = descriptor.template?.ast
  if (root) for (const child of root.children ?? []) walk(child, null)

  return {
    file, framework: 'vue', nodes, imports: ctx.imports, dataSources: [],
    script: ctx.script, degraded: ctx.degraded
  }
}
