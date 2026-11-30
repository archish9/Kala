import { knownAttr, attrState } from './lib/overlay.mjs'
import { NON_CREDENTIAL_SECRET_HINT } from './lib/mwg-tokens.mjs'

export default function passwordAutocomplete(node, { doc }) {
  if (node.kind !== 'element' || node.name.toLowerCase() !== 'input') return null
  if (knownAttr(node, 'type') !== 'password') return null
  // A spread or a bound autocomplete may supply it; only missing or "off" is a finding.
  if (node.attrsOpen) return null
  const ac = attrState(node, 'autocomplete')
  if (ac === 'unknown' || (ac === 'known' && knownAttr(node, 'autocomplete') !== 'off')) return null
  for (const a of ['disabled', 'readonly', 'hidden']) if (attrState(node, a) !== 'absent') return null
  const ident = ['name', 'id', 'placeholder', 'aria-label'].map(a => knownAttr(node, a) ?? '').join(' ')
  if (NON_CREDENTIAL_SECRET_HINT.test(ident)) return null
  return {
    rule: 'password-autocomplete',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'A password input has no autocomplete token, so password managers cannot fill or save it.',
    fix: 'Add autocomplete="current-password" on a sign-in field, or autocomplete="new-password" on a sign-up or change-password field. ' +
      'Read platform guide `autofill-sign-in-form` before changing it.'
  }
}
