export default function dialogBackdropClick(node, { doc }) {
  const backdrop = (node.handlers ?? []).some(h =>
    h.event === 'click' && h.reads.includes('target') &&
    h.calls.length > 0 && h.calls.every(c => c === 'close'))
  if (!backdrop) return null
  return {
    rule: 'dialog-backdrop-click',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'A <dialog> closes itself from a hand-written backdrop click check.',
    fix: 'Use the closedby="any" attribute for light dismiss instead of comparing event.target. ' +
      'Read platform guide `dialog` before changing it. Leave it if the project must support browsers without closedby.'
  }
}
