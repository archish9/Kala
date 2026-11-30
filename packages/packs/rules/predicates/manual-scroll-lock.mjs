import { isScrollLock } from './lib/overlay.mjs'

export default function manualScrollLock(doc) {
  return (doc.script?.styleWrites ?? []).filter(isScrollLock).map(w => ({
    rule: 'manual-scroll-lock',
    sev: 'warn',
    file: doc.file,
    line: w.line,
    msg: 'The page scroll is locked by hand on body or html.',
    fix: 'A modal <dialog> opened with showModal() stops the page scrolling underneath it; drop the manual lock. ' +
      'Read platform guide `prevent-page-scroll-under-modal-dialog` before changing it.'
  }))
}
