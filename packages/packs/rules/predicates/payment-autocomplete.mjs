import { knownAttr, attrState } from './lib/overlay.mjs'
import {
  PAYMENT_AUTOCOMPLETE_TOKENS, CARD_NUMBER_HINT, CARD_EXPIRY_HINT, CARD_CSC_HINT, CARDHOLDER_HINT,
  NON_CARD_HINT, SEARCH_FILTER_HINT, NON_PAYMENT_INPUT_TYPES
} from './lib/mwg-tokens.mjs'

const GUIDE_TAIL = ' Read platform guide `autofill-payment-form` before changing it.'

export default function paymentAutocomplete(node, { doc }) {
  if (node.kind !== 'element' || node.name.toLowerCase() !== 'input' || node.attrsOpen) return null
  if (attrState(node, 'type') === 'unknown' || attrState(node, 'autocomplete') === 'unknown') return null
  const type = knownAttr(node, 'type') ?? 'text'
  if (NON_PAYMENT_INPUT_TYPES.has(type)) return null
  for (const a of ['disabled', 'readonly', 'hidden']) if (attrState(node, a) !== 'absent') return null

  const ident = ['name', 'id', 'placeholder', 'aria-label'].map(a => knownAttr(node, a) ?? '').join(' ')
  // The exclusion hints use word boundaries, so split camelCase first ("giftCardNumber").
  const raw = ['name', 'id', 'placeholder', 'aria-label']
    .map(a => (node.attrs[a]?.state === 'known' ? String(node.attrs[a].value) : '')).join(' ')
  const words = raw.replace(/([a-z])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase()
  if (SEARCH_FILTER_HINT.test(words) || NON_CARD_HINT.test(words)) return null

  const hit = (msg, fix) => ({
    rule: 'payment-autocomplete', sev: 'warn', file: doc.file, line: node.loc.line, msg, fix: fix + GUIDE_TAIL
  })

  if (type === 'password') {
    return CARD_CSC_HINT.test(ident)
      ? hit('A card security code uses type="password".',
        'Use type="text" with inputmode="numeric" and autocomplete="cc-csc".')
      : null
  }
  if (type === 'number' && CARD_NUMBER_HINT.test(ident)) {
    return hit('A card number uses type="number", which drops leading zeros and breaks autofill.',
      'Use type="text" with inputmode="numeric" and autocomplete="cc-number".')
  }

  const tokens = (knownAttr(node, 'autocomplete') ?? '').split(/\s+/)
  if (tokens.some(t => PAYMENT_AUTOCOMPLETE_TOKENS.has(t))) return null

  const missing = token => hit(`A payment field has no autocomplete="${token}".`, `Add autocomplete="${token}".`)
  if (CARD_NUMBER_HINT.test(ident)) return missing('cc-number')
  if (CARD_EXPIRY_HINT.test(ident)) {
    return missing(/month/i.test(ident) ? 'cc-exp-month' : /year/i.test(ident) ? 'cc-exp-year' : 'cc-exp')
  }
  if (CARD_CSC_HINT.test(ident)) return missing('cc-csc')
  if (CARDHOLDER_HINT.test(ident)) return missing('cc-name')
  return null
}
