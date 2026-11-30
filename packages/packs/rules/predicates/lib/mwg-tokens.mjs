/**
 * Token data for the attribute rules that were re-expressed from Modern Web
 * Guidance's legacy-scan (https://github.com/GoogleChrome/modern-web-guidance,
 * Apache-2.0). The lists below are copied from upstream as data and modified:
 * kala matches them against IR attribute facts, not source text. Detection
 * logic is kala's own.
 */

/**
 * Source: legacy-scan/rules/autofill-payment-form.ts
 * (VALID_PAYMENT_AUTOCOMPLETE_TOKENS, *_REGEX, NON_PAYMENT_INPUT_TYPES).
 */
export const PAYMENT_AUTOCOMPLETE_TOKENS = new Set([
  'cc-number', 'cc-name', 'cc-given-name', 'cc-additional-name', 'cc-family-name',
  'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc', 'cc-type',
  'transaction-amount', 'transaction-currency'
])
export const CARD_NUMBER_HINT =
  /(?:card[-_]?num(?:ber)?|cc[-_]?num(?:ber)?|credit[-_]?card|card[-_]?no|\bpan\b|(?:card|cc)[-_]?account[-_]?number)/i
export const CARD_EXPIRY_HINT =
  /(?:cc[-_]?exp(?:ir(?:y|ation))?|card[-_]?exp|exp[-_]?date|exp[-_]?month|exp[-_]?year)/i
export const CARD_CSC_HINT =
  /(?:\bcc[-_]?csc\b|\bcc[-_]?cvv\b|\bcc[-_]?cvc\b|\bcvv2?\b|\bcvc2?\b|\bcsc\b|\bcard[-_]?code\b|\bsecurity[-_]?code\b)/i
export const CARDHOLDER_HINT = /(?:cc[-_]?name|cardholder[-_]?name|name[-_]?on[-_]?card|\bcardholder\b)/i
export const NON_CARD_HINT =
  /\b(?:bank|routing|iban|swift|gift[-_]?card|loyalty|phone|ssn|id[-_]?card|task[-_]?card|kanban|flashcard|trello|greeting[-_]?card|postcard|invitation)\b/i
export const SEARCH_FILTER_HINT = /\b(?:search|filter|find|query|keyword|lookup|sort)\b/i
export const NON_PAYMENT_INPUT_TYPES = new Set([
  'search', 'submit', 'button', 'reset', 'checkbox', 'radio', 'email', 'url', 'tel', 'range', 'file'
])

/** Source: legacy-scan/rules/autofill-address-form.ts (ADDRESS_FIELD_REGEX, NON_POSTAL_QUALIFIER_REGEX, NON_ADDRESS_INPUT_TYPES). */
export const ADDRESS_FIELD_HINT =
  /(?:^|[_-])(street[-_]?address|address[-_]?line[-_]?1|address1|postal[-_]?code|zip[-_]?code|zipcode)(?:$|[_-])/i
export const NON_POSTAL_QUALIFIER = /(?:^|[_-])(?:email|ip|mac|wallet|url|server)(?:$|[_-])/i
export const NON_ADDRESS_INPUT_TYPES = new Set([
  'search', 'hidden', 'checkbox', 'radio', 'submit', 'button', 'reset', 'email', 'url', 'tel', 'password'
])
/** kala addition: the `postcode` spelling, which upstream's regex does not list. */
export const POSTCODE_HINT = /(?:^|[_-])postcode(?:$|[_-])/i

/** Source: legacy-scan/rules/helpers/password-credential.ts (NON_CREDENTIAL_SECRET_REGEX). */
export const NON_CREDENTIAL_SECRET_HINT =
  /(?:proxy|webhook|\bdb[-_.]?(?:config|pass|pwd|password)|smtp|ssh|ftp|database|\bdb\b|api[-_]?key|secret[-_]?key|secret|token|wifi|psk|cvv|cvc|csc|pin\b|mqtt|bridge[-_]?settings|\bsvn\b|passphrase|encrypt|decrypt|wallet|keystore)/i

/** Source: legacy-scan/rules/progress.ts (CIRCULAR_OR_SPINNER_CLASS_REGEX). */
export const CIRCULAR_OR_SPINNER_CLASS =
  /\b(?:progress-ring|circular-progress|circle-progress|radial-progress|spinner|spinner-border|spinner-grow|loading-spinner)\b/i
