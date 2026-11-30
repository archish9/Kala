/**
 * Libraries the web platform now replaces. Each row names a native feature and the
 * platform guide that explains the modern pattern (every guide id exists in
 * packages/packs/platform/index.json; a test enforces it).
 */
export default [
  { packages: ['react-modal', '@reach/dialog'], guide: 'dialog', feature: '<dialog>',
    msg: 'A modal library re-implements what <dialog> does natively.' },
  { packages: ['focus-trap', 'focus-trap-react', 'react-focus-lock'], guide: 'dialog', feature: '<dialog> with showModal()',
    msg: 'Focus trapping is built into <dialog> opened with showModal().' },
  { packages: ['body-scroll-lock', 'body-scroll-lock-upgrade', 'react-remove-scroll'],
    guide: 'prevent-page-scroll-under-modal-dialog', feature: 'overscroll-behavior',
    msg: 'Scroll locking under a modal is done in CSS with overscroll-behavior.' },
  { packages: ['tippy.js', '@tippyjs/react'], guide: 'interest-triggered-tooltips', feature: 'popover="hint" with interestfor',
    msg: 'A tooltip library re-implements hover and focus triggered popovers the platform now provides.' },
  { packages: ['aos', 'scrollreveal', 'sal.js', 'wowjs'], guide: 'scroll-entry-exit-effects', feature: 'scroll-driven animations',
    msg: 'Reveal-on-scroll libraries are replaced by CSS scroll-driven animations.' },
  { packages: ['autosize', 'react-textarea-autosize'], guide: 'form-fields-automatically-fit-contents', feature: 'field-sizing: content',
    msg: 'Auto-growing fields no longer need JavaScript; CSS field-sizing does it.' },
  { packages: ['react-wrap-balancer', 'balance-text'], guide: 'improve-text-layout-and-legibility', feature: 'text-wrap: balance',
    msg: 'Balanced headings are a one-line CSS property, text-wrap: balance.' },
  { packages: ['nouislider'], guide: 'slider', feature: '<input type="range">',
    msg: 'A slider library re-implements <input type="range">, which is natively accessible and styleable.' },
  { packages: ['quicklink', 'instant.page', 'flying-pages'], guide: 'improve-next-page-load-performance', feature: 'Speculation Rules',
    msg: 'Link prefetching libraries are replaced by Speculation Rules.' }
]
