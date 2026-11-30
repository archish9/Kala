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

const matches = from =>
  ACCESSIBLE_LIBRARY_PREFIXES.some(p => from.startsWith(p))

/** True when the component's root identifier was imported from an allowlisted package. */
export function isAccessibleImport(doc, componentName) {
  const root = String(componentName).split('.')[0]
  return (doc.imports ?? []).some(i => i.name === root && matches(i.from))
}
