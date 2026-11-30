/**
 * Component libraries that ship accessible dialogs, focus handling and
 * dismissal. A component imported from one of these is exempt from the
 * hand-made-* rules, and the libraries themselves are never flagged.
 * Data lives in lib/ because the predicate loaders only import top-level .mjs.
 */
export const ACCESSIBLE_LIBRARY_PREFIXES = [
  '@radix-ui/',
  '@headlessui/',
  'react-aria',
  '@react-aria/',
  'react-aria-components',
  '@mui/',
  '@chakra-ui/',
  '@mantine/',
  '@ark-ui/'
]

/**
 * An entry ending in `/` is a scope (`@radix-ui/` matches any package in it);
 * any other entry is one package, matched exactly or by subpath, so
 * `react-aria` never matches the unrelated `react-aria-modal`.
 */
const matches = from =>
  ACCESSIBLE_LIBRARY_PREFIXES.some(p =>
    p.endsWith('/') ? from.startsWith(p) : from === p || from.startsWith(p + '/'))

/** True when the component's root identifier was imported from an allowlisted package. */
export function isAccessibleImport(doc, componentName) {
  const root = String(componentName).split('.')[0]
  return (doc.imports ?? []).some(i => i.name === root && matches(i.from))
}
