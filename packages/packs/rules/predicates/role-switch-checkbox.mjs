import { knownAttr, attrState } from './lib/overlay.mjs'

export default function roleSwitchCheckbox(node, { doc }) {
  if (node.kind !== 'element' || node.name.toLowerCase() !== 'input') return null
  if (knownAttr(node, 'type') !== 'checkbox' || knownAttr(node, 'role') !== 'switch') return null
  // A spread or a bound `switch` may already supply the native attribute.
  if (node.attrsOpen || attrState(node, 'switch') !== 'absent') return null
  return {
    rule: 'role-switch-checkbox',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'A checkbox is turned into a switch with role="switch" instead of the native switch attribute.',
    fix: 'Add the `switch` attribute to the checkbox input and style it with appearance/::checkmark. ' +
      'Read platform guide `switch` before changing it. Leave it if the project must support browsers without native switch.'
  }
}
