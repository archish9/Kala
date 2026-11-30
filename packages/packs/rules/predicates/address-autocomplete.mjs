import { knownAttr, attrState, isFieldNode, nodesById } from './lib/overlay.mjs'
import {
  ADDRESS_FIELD_HINT, POSTCODE_HINT, NON_POSTAL_QUALIFIER, NON_ADDRESS_INPUT_TYPES
} from './lib/mwg-tokens.mjs'

const isAddressIdentifier = s => {
  const v = s.trim().toLowerCase()
  if (!v || NON_POSTAL_QUALIFIER.test(v) || v.includes('search')) return false
  return v === 'address_1' || v === 'address-1' || ADDRESS_FIELD_HINT.test(v) || POSTCODE_HINT.test(v)
}

const inForm = (node, doc) => {
  if (attrState(node, 'form') !== 'absent') return true
  const byId = nodesById(doc)
  for (let p = node.parent && byId.get(node.parent); p; p = p.parent ? byId.get(p.parent) : undefined) {
    if (p.name.toLowerCase() === 'form') return true
  }
  return false
}

export default function addressAutocomplete(node, { doc }) {
  if (!isFieldNode(node, doc, 'input', 'textarea') || node.attrsOpen) return null
  if (attrState(node, 'type') === 'unknown' || attrState(node, 'autocomplete') === 'unknown') return null
  if (NON_ADDRESS_INPUT_TYPES.has(knownAttr(node, 'type') ?? 'text')) return null
  for (const a of ['disabled', 'readonly', 'hidden']) if (attrState(node, a) !== 'absent') return null
  const name = knownAttr(node, 'name') ?? '', id = knownAttr(node, 'id') ?? ''
  if (/search/.test(name) || /search/.test(id)) return null
  const field = isAddressIdentifier(name) ? name : isAddressIdentifier(id) ? id : null
  if (!field) return null
  const ac = knownAttr(node, 'autocomplete')
  if (ac && ac !== 'off') return null
  if (!inForm(node, doc)) return null
  const postal = /zip|postal|postcode/i.test(field)
  const token = postal ? 'postal-code' : node.kind === 'element' && node.name.toLowerCase() === 'textarea' ? 'street-address' : 'address-line1'
  return {
    rule: 'address-autocomplete',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: `An address field ("${field}") in a form has no autocomplete token.`,
    fix: `Add autocomplete="${token}". Read platform guide \`autofill-address-form\` before changing it.`
  }
}
