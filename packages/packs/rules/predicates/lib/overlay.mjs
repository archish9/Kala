/**
 * Shared overlay-detection helpers for the hand-made-* rules.
 * Lives in lib/ because the predicate loaders only import top-level .mjs.
 */
import { isAccessibleImport } from './accessible-libraries.mjs'

/**
 * One value per document, computed on first use. Node predicates run once per
 * node, so anything derived from the whole document is built once, not per node.
 */
export const perDoc = compute => {
  const cache = new WeakMap()
  return doc => {
    if (!cache.has(doc)) cache.set(doc, compute(doc))
    return cache.get(doc)
  }
}

/** The document's nodes by id. */
export const nodesById = perDoc(doc => new Map(doc.nodes.map(n => [n.id, n])))

/** Lower-cased value of a known attribute, else null (absent or unknown). */
export const knownAttr = (node, name) => {
  const a = Object.hasOwn(node.attrs, name) ? node.attrs[name] : undefined
  if (!a || a.state !== 'known') return null
  return a.value === true ? 'true' : String(a.value).trim().toLowerCase()
}

/** 'absent' | 'known' | 'unknown' — unlike knownAttr, tells a missing attribute from a bound one. */
export const attrState = (node, name) => {
  const a = Object.hasOwn(node.attrs, name) ? node.attrs[name] : undefined
  return !a || a.state === 'absent' ? 'absent' : a.state === 'known' ? 'known' : 'unknown'
}

/**
 * A form-field candidate for the attribute-value rules: an element named one of
 * `names`, or any component (`<Input>`, `<TextField>`) matched on its attribute
 * values alone, unless it comes from an accessible component library.
 */
export const isFieldNode = (node, doc, ...names) =>
  node.kind === 'element'
    ? names.includes(node.name.toLowerCase())
    : node.kind === 'component' && !isAccessibleImport(doc, node.name)

export const hasRole = (node, ...wanted) => {
  const role = knownAttr(node, 'role')
  return !!role && role.split(/\s+/).some(r => wanted.includes(r))
}

/** A node declaring itself a modal by role or aria-modal, not a native <dialog>. */
export const isHandMadeDialog = (node, doc) => {
  if (node.kind === 'element' && node.name.toLowerCase() === 'dialog') return false
  if (node.kind === 'component' && isAccessibleImport(doc, node.name)) return false
  return hasRole(node, 'dialog', 'alertdialog') || knownAttr(node, 'aria-modal') === 'true'
}

export const isScrollLock = w =>
  (w.target === 'body' || w.target === 'html') && typeof w.value === 'string' && (
    (/^overflow(-[xy])?$/.test(w.prop) && w.value.trim().toLowerCase() === 'hidden') ||
    (w.prop === 'class' && /^(overflow-hidden|no-scroll|modal-open)$/.test(w.value.trim()))
  )

export const isEscape = key => /^(escape|esc)$/i.test(key)

/** Calls that only manage the event itself; on their own they do nothing to an overlay. */
export const EVENT_NOISE = new Set(['preventDefault', 'stopPropagation'])

/** A handler's calls other than the event-management noise. */
export const effectCalls = h => h.calls.filter(c => !EVENT_NOISE.has(c))
