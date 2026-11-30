import { knownAttr } from './lib/overlay.mjs'

export default function bootstrapScrollspy(node, { doc }) {
  const attr = ['data-spy', 'data-bs-spy'].find(a => knownAttr(node, a) === 'scroll')
  if (!attr) return null
  return {
    rule: 'bootstrap-scrollspy',
    sev: 'info',
    file: doc.file,
    line: node.loc.line,
    msg: `Bootstrap scrollspy (${attr}="scroll") tracks the active section with script.`,
    fix: 'Use CSS scroll-target-group: auto with :target-current on the nav links. ' +
      'Read platform guide `scrollspy` before changing it. Leave it if the project must support browsers without scroll-target-group.'
  }
}
