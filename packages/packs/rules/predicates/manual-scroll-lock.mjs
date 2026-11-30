import { isScrollLock } from './lib/overlay.mjs'

export default function manualScrollLock(doc) {
  return (doc.script?.styleWrites ?? []).filter(isScrollLock).map(w => ({
    rule: 'manual-scroll-lock',
    sev: 'warn',
    file: doc.file,
    line: w.line,
    msg: 'The page scroll is locked by hand on body or html.',
    fix: 'Drop the overflow lock on body/html and contain scrolling in CSS instead: ' +
      'overscroll-behavior: contain on dialog:modal, and overflow: hidden; overscroll-behavior: contain on dialog::backdrop. ' +
      'Read platform guide `prevent-page-scroll-under-modal-dialog` before changing it.'
  }))
}
