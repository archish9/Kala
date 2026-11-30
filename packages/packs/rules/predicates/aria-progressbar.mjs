import { knownAttr, attrState, hasRole } from './lib/overlay.mjs'
import { CIRCULAR_OR_SPINNER_CLASS } from './lib/mwg-tokens.mjs'

export default function ariaProgressbar(node, { doc }) {
  if (node.kind !== 'element' || !hasRole(node, 'progressbar')) return null
  if (/^(progress|svg|circle)$/i.test(node.name)) return null
  // No aria-valuenow means indeterminate: a spinner, not a determinate bar.
  if (attrState(node, 'aria-valuenow') === 'absent') return null
  const cls = `${knownAttr(node, 'class') ?? ''} ${knownAttr(node, 'classname') ?? ''} ${knownAttr(node, 'id') ?? ''}`
  if (CIRCULAR_OR_SPINNER_CLASS.test(cls)) return null
  // A ring drawn with svg/circle children is not a linear bar.
  const byId = new Map(doc.nodes.map(n => [n.id, n]))
  const hasSvg = id => (byId.get(id)?.children ?? []).some(c => {
    const k = byId.get(c)
    return !!k && (/^(svg|circle)$/i.test(k.name) || hasSvg(c))
  })
  if (hasSvg(node.id)) return null
  return {
    rule: 'aria-progressbar',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'A determinate progress bar is built from role="progressbar" and aria-valuenow.',
    fix: 'Use <progress value max> and style it with accent-color or its pseudo-elements. ' +
      'Read platform guide `progress` before changing it.'
  }
}
