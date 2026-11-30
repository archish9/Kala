import { isAccessibleImport } from './lib/accessible-libraries.mjs'
import { hasRole } from './lib/overlay.mjs'

export default function handMadeTooltip(node, { doc }) {
  if (!hasRole(node, 'tooltip')) return null
  if (node.kind === 'component' && isAccessibleImport(doc, node.name)) return null
  // A spread or an unknown popover value may supply the native attribute.
  if (node.attrsOpen || Object.hasOwn(node.attrs, 'popover')) return null
  return {
    rule: 'hand-made-tooltip',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'A tooltip is built by hand with role="tooltip" and no popover attribute.',
    fix: 'Use popover="hint" with interestfor on the trigger, so hover and focus show it without script. ' +
      'Read platform guide `interest-triggered-tooltips` before changing it. Leave it if the project must support browsers without interest invokers.'
  }
}
