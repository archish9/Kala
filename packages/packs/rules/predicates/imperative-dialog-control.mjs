const NATIVE = new Set(['showModal', 'close', 'showPopover', 'hidePopover', 'togglePopover'])
const NOISE = new Set(['preventDefault', 'stopPropagation'])

/** `close` alone is ambiguous (ws.close, window.close, a hook's close), so it needs native-dialog evidence in the file. */
const hasNativeOverlay = doc =>
  doc.nodes.some(n =>
    (n.kind === 'element' && n.name.toLowerCase() === 'dialog') ||
    Object.hasOwn(n.attrs, 'popover'))

export default function imperativeDialogControl(node, { doc }) {
  if (Object.hasOwn(node.attrs, 'command') || Object.hasOwn(node.attrs, 'commandfor')) return null
  const imperative = (node.handlers ?? []).some(h => {
    if (h.event !== 'click' || !h.resolved || h.writes.length > 0) return false
    const calls = h.calls.filter(c => !NOISE.has(c))
    if (calls.length === 0 || !calls.every(c => NATIVE.has(c))) return false
    return calls.some(c => c !== 'close') || hasNativeOverlay(doc)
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
