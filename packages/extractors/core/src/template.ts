import type { AttrValue, HandlerFact } from '@kala/kernel/ir/types.js'
import { known, unknown, type Fact, type StyleOrigin } from '@kala/kernel/ir/fact.js'

/**
 * The fact for a bound attribute (`:x="…"`, `x={…}`) whose expression is a
 * literal, mirroring the React extractor: a boolean is stringified on `aria-*`
 * and `data-*` (the DOM writes "true"/"false" there), otherwise `true` is a
 * present boolean attribute and `false` is omitted (`null`, not recorded). A
 * string literal is its value; anything else is unknown.
 */
export const boundAttr = (
  name: string, literal: string | boolean | undefined, origin: StyleOrigin
): Fact<AttrValue> | null => {
  if (typeof literal === 'string') return known(literal, origin)
  if (typeof literal === 'boolean') {
    if (/^(aria|data)-/.test(name)) return known(String(literal), origin)
    return literal ? known(true, origin) : null
  }
  return unknown('dynamic-expression')
}

/** A literal expression's value from source (`true`, `'x'`, `` `x` ``), else undefined. */
export const literalFromSource = (src: string): string | boolean | undefined => {
  const s = src.trim()
  if (s === 'true') return true
  if (s === 'false') return false
  const m = /^(['"`])((?:(?!\1)[^\\])*)\1$/.exec(s)
  if (!m || (m[1] === '`' && m[2]!.includes('${'))) return undefined
  return m[2]
}

/** One script block: its text and the 1-based file line its first character sits on. */
export type ScriptBlock = { content: string; line: number }

/**
 * Joins script blocks into one source in which every block keeps its real file
 * lines, by padding with newlines, so one analysis (one function table) spans
 * them all and reports file line numbers with `lineOffset: 0`. Blocks must be
 * in document order.
 */
export const joinScriptBlocks = (blocks: ScriptBlock[]): string => {
  let out = ''
  let line = 1
  for (const b of blocks) {
    const pad = Math.max(b.line - line, out === '' ? 0 : 1)
    out += '\n'.repeat(pad) + b.content
    line += pad + (b.content.match(/\n/g)?.length ?? 0)
  }
  return out
}

/**
 * A `.self` (Vue) / `|self` (Svelte 4) modifier runs the handler only when
 * `event.target === event.currentTarget`: the same reads as writing that check
 * by hand, so rules see one fact whichever spelling was used.
 */
export const readsTarget = (h: HandlerFact): void => {
  for (const r of ['target', 'currentTarget']) if (!h.reads.includes(r)) h.reads.push(r)
}
