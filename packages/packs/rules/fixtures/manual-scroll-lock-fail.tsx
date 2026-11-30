export function lock(open: boolean) {
  document.body.style.overflow = 'hidden'
  document.body.classList.add('no-scroll')
  document.documentElement.style.overflow = open ? 'hidden' : ''
}
