import { parse } from 'parse5'
import {
  resolveTailwindClasses, parseInlineStyle, parseStyleSheet,
  declsToStyleFacts, rulesFor, mergeFacts, analyzeScript, analyzeScriptBlocks, emptyScriptContext,
  joinScriptBlocks, type ElementKey, type CssRule, type ScriptBlock, type ScriptContext
} from '@kala/extractor-core'
import {
  makeNode, emptyStyleFacts, type AttrValue, type HandlerFact, type IRDoc,
  type IRNode, type StyleFacts
} from '@kala/kernel/ir/types.js'
import { known, unknown, type Fact } from '@kala/kernel/ir/fact.js'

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
const attr = (node: any, name: string): string | null =>
  (node.attrs ?? []).find((a: any) => a.name === name)?.value ?? null

const collectStyles = (node: any, out: string[]): void => {
  if (node.tagName === 'style') {
    const text = node.childNodes?.[0]?.value
    if (typeof text === 'string') out.push(text)
  }
  for (const c of node.childNodes ?? []) collectStyles(c, out)
}

/** `type` values a browser runs as JavaScript (absent/empty counts as classic). */
const JS_TYPE = /^\s*(module|(text|application)\/(x-)?(java|ecma)script)?\s*$/i

type Scripts = { classic: ScriptBlock[]; module: ScriptBlock[] }

/** Inline `<script>` bodies by kind, each with the file line its text starts on. */
const collectScripts = (node: any, out: Scripts): void => {
  if (node.tagName === 'script' && attr(node, 'src') === null) {
    const type = attr(node, 'type') ?? ''
    const text = node.childNodes?.[0]?.value
    const line = node.sourceCodeLocation?.startTag?.endLine
    if (JS_TYPE.test(type) && typeof text === 'string' && typeof line === 'number') {
      (type.trim().toLowerCase() === 'module' ? out.module : out.classic).push({ content: text, line })
    }
  }
  for (const c of node.childNodes ?? []) collectScripts(c, out)
}

/**
 * Classic and module scripts parse differently (sloppy mode is legal only in a
 * classic one), so each kind is analysed on its own, padded to file lines; the
 * facts are merged into one document in line order.
 */
const analyseScripts = (scripts: Scripts) => {
  const classic = scripts.classic.length > 0
    ? analyzeScript(joinScriptBlocks(scripts.classic), { lineOffset: 0, sourceType: 'script' })
    : null
  // Each module script is its own scope, so the same import in two is legal.
  const module = scripts.module.length > 0 ? analyzeScriptBlocks(scripts.module) : null
  const ctxs = [classic, module].filter((c): c is ScriptContext => c !== null)
  const byLine = <T extends { line: number }>(xs: T[]): T[] => xs.sort((a, b) => a.line - b.line)

  // Inline handlers (`onclick="…"`) look names up in one table: with both kinds
  // present, all bodies are joined once more just to resolve them.
  const handlerCtx = classic && module
    ? analyzeScript(
      joinScriptBlocks([...scripts.classic, ...scripts.module].sort((a, b) => a.line - b.line)),
      { lineOffset: 0, sourceType: 'script' }
    )
    : classic ?? module ?? emptyScriptContext()

  return {
    imports: byLine(ctxs.flatMap(c => c.imports)),
    script: {
      styleWrites: byLine(ctxs.flatMap(c => c.script.styleWrites)),
      listeners: byLine(ctxs.flatMap(c => c.script.listeners))
    },
    degraded: ctxs.flatMap(c => c.degraded),
    handlerCtx
  }
}

const collectAttrs = (node: any, source: string, ctx: ScriptContext) => {
  const attrs: Record<string, Fact<AttrValue>> = {}
  const handlers: HandlerFact[] = []
  const locs = node.sourceCodeLocation?.attrs ?? {}
  for (const a of node.attrs ?? []) {
    const name: string = a.name
    if (/^on[a-z]/.test(name)) {
      handlers.push(ctx.handlerFromStatements(String(a.value), name.slice(2)))
      continue
    }
    const loc = locs[name]
    const raw = loc ? source.slice(loc.startOffset, loc.endOffset) : name
    // parse5 reports `<input disabled>` and `disabled=""` alike; only the
    // source tells a bare boolean attribute from an empty value (`alt=""`).
    const bare = loc !== undefined && !raw.includes('=')
    attrs[name] = known(bare ? true : String(a.value), { kind: 'attribute', raw })
  }
  return { attrs, handlers }
}

export const extractHtml = (source: string, file: string): IRDoc => {
  // Without sourceCodeLocationInfo every location is undefined, and locations
  // are also how synthesized html/head/body nodes are told apart from real ones.
  const doc = parse(source, { sourceCodeLocationInfo: true }) as any

  const scripts: Scripts = { classic: [], module: [] }
  collectScripts(doc, scripts)
  const facts = analyseScripts(scripts)

  const styleTexts: string[] = []
  collectStyles(doc, styleTexts)
  const sheet: CssRule[] = styleTexts.flatMap(t => parseStyleSheet(t).rules)

  const nodes: IRNode[] = []
  let seq = 0

  const walk = (node: any, parentId: string | null): void => {
    const tag: string | undefined = node.tagName

    // parse5 inserts html, head, and body around a fragment. Those synthesized
    // nodes have no source location, so skipping location-less elements keeps a
    // fragment from gaining nodes nobody wrote.
    const synthesized = tag !== undefined && !node.sourceCodeLocation
    // <script> stays a node (its src/type matter); its body is script, not markup.
    const skip = tag === undefined || tag === 'style' || synthesized

    let id = parentId

    if (!skip) {
      id = `n${++seq}`
      const className = attr(node, 'class')
      const inline = attr(node, 'style')

      const key: ElementKey = {
        tag,
        classes: className ? className.split(/\s+/).filter(Boolean) : [],
        id: attr(node, 'id')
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

      if (className) layers.push(resolveTailwindClasses(className))

      if (inline) {
        layers.push(declsToStyleFacts(
          parseInlineStyle(inline), { kind: 'inline', raw: inline }
        ))
      }

      const textChild = (node.childNodes ?? []).find(
        (c: any) => c.nodeName === '#text' && String(c.value).trim().length > 0
      )

      const { attrs, handlers } = collectAttrs(node, source, facts.handlerCtx)

      nodes.push(makeNode({
        id,
        name: tag,
        kind: /^[A-Z]/.test(tag) ? 'component' : 'element',
        parent: parentId,
        style: layers.length > 0 ? mergeFacts(layers) : emptyStyleFacts(),
        attrs,
        handlers,
        text: tag !== 'script' && textChild ? String(textChild.value).trim() : null,
        loc: {
          line: node.sourceCodeLocation?.startLine ?? 1,
          col: node.sourceCodeLocation?.startCol ?? 0
        }
      }))

      if (parentId) {
        nodes.find(n => n.id === parentId)?.children.push(id)
      }
    }

    if (tag === 'style' || tag === 'script') return
    for (const child of node.childNodes ?? []) walk(child, id)
  }

  walk(doc, null)

  return {
    file, framework: 'html', nodes, imports: facts.imports, dataSources: [],
    script: facts.script, degraded: facts.degraded
  }
}
