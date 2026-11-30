import { isAccessibleImport } from './lib/accessible-libraries.mjs'
import { isHandMadeDialog, hasRole, isScrollLock, isEscape, effectCalls } from './lib/overlay.mjs'

/**
 * Esc must lead to an action: Vue key modifiers can populate `keys` on
 * handlers that were never resolved, so keys alone proves nothing, and
 * preventDefault/stopPropagation alone close nothing.
 */
const closesOnEscape = h =>
  (h.event === 'keydown' || h.event === 'keyup') &&
  h.keys.some(isEscape) && (effectCalls(h).length > 0 || h.writes.length > 0)

/** A menu, listbox or tooltip role, unless an accessible library's component carries it. */
const handMadeRoleOverlay = (n, doc) =>
  hasRole(n, 'menu', 'listbox', 'tooltip') &&
  !(n.kind === 'component' && isAccessibleImport(doc, n.name))

export default function manualEscapeClose(doc) {
  const overlay =
    doc.nodes.some(n => isHandMadeDialog(n, doc) || handMadeRoleOverlay(n, doc)) ||
    (doc.script?.styleWrites ?? []).some(isScrollLock)
  if (!overlay) return []

  const hit = line => ({
    rule: 'manual-escape-close',
    sev: 'warn',
    file: doc.file,
    line,
    msg: 'Escape-to-close is wired by hand on an overlay.',
    fix: 'A <dialog> opened with showModal() (or a popover) closes on Escape natively; remove the key handler. ' +
      'Read platform guide `dialog` before changing it.'
  })

  const out = []
  for (const n of doc.nodes) {
    if (n.kind === 'element' && /^(input|textarea)$/i.test(n.name)) continue
    if (n.kind === 'component' && isAccessibleImport(doc, n.name)) continue
    for (const h of n.handlers ?? []) if (closesOnEscape(h)) out.push(hit(n.loc.line))
  }
  for (const l of doc.script?.listeners ?? []) {
    // Listeners on other elements are unlinked to nodes, so the input/textarea exemption can't apply.
    if (l.target === 'other') continue
    if (closesOnEscape(l.handler)) out.push(hit(l.line))
  }
  return out
}
