import { isHandMadeDialog } from './lib/overlay.mjs'

export default function handMadeDialog(node, { doc }) {
  if (!isHandMadeDialog(node, doc)) return null
  return {
    rule: 'hand-made-dialog',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'An element declares itself a modal dialog by hand instead of using the native <dialog>.',
    fix: 'Use <dialog> with showModal(), which gives focus trapping, Escape, inertness and a backdrop for free. ' +
      'Read platform guide `dialog` before changing it. Leave it if the project must support browsers without <dialog>.'
  }
}
