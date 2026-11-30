/**
 * Narrowed from MWG's ime-safe-enter-submit: only a <textarea> keydown that
 * resolves to Enter + preventDefault + another effect, with no composition
 * check. Plain inputs submit natively, so they are never flagged. A handler
 * that reads metaKey or ctrlKey is a Cmd/Ctrl+Enter send, which IME
 * confirmation never triggers, so it needs no composition check.
 */
export default function imeUnsafeEnter(node, { doc }) {
  if (node.kind !== 'element' || node.name.toLowerCase() !== 'textarea') return null
  const bad = node.handlers.some(h =>
    h.event === 'keydown' && h.resolved &&
    h.keys.some(k => k.toLowerCase() === 'enter') &&
    h.calls.includes('preventDefault') &&
    (h.calls.some(c => c !== 'preventDefault') || h.writes.length > 0) &&
    !h.reads.includes('isComposing') && !h.reads.includes('keyCode') &&
    !h.reads.includes('metaKey') && !h.reads.includes('ctrlKey'))
  if (!bad) return null
  return {
    rule: 'ime-unsafe-enter',
    sev: 'warn',
    file: doc.file,
    line: node.loc.line,
    msg: 'Enter submits from a keydown handler without checking for IME composition.',
    fix: 'Return early when event.isComposing is true so confirming an IME candidate does not send the message. ' +
      'Read platform guide `ime-safe-enter-submit` before changing it.'
  }
}
