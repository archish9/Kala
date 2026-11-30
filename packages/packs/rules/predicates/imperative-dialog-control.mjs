const NATIVE = new Set(['showModal', 'close', 'showPopover', 'hidePopover', 'togglePopover'])
const NOISE = new Set(['preventDefault', 'stopPropagation'])

export default function imperativeDialogControl(node, { doc }) {
  if (Object.hasOwn(node.attrs, 'command') || Object.hasOwn(node.attrs, 'commandfor')) return null
  const imperative = (node.handlers ?? []).some(h => {
    if (h.event !== 'click' || !h.resolved || h.writes.length > 0) return false
    const calls = h.calls.filter(c => !NOISE.has(c))
    return calls.length > 0 && calls.every(c => NATIVE.has(c))
  })
  if (!imperative) return null
  return {
    rule: 'imperative-dialog-control',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'A button opens or closes a dialog or popover with a script whose only job is that one call.',
    fix: "Use the button's commandfor and command attributes (e.g. command=\"show-modal\") and drop the click handler. " +
      'Read platform guide `declarative-dialog-popover-control` before changing it.'
  }
}
