/**
 * Shared overlay-detection helpers for the hand-made-* rules.
 * Lives in lib/ because the predicate loaders only import top-level .mjs.
 */
import { isAccessibleImport } from './accessible-libraries.mjs'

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
