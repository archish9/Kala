export function Screen({ setOpen }: { setOpen: (v: boolean) => void }) {
  return (
    <div
      role="dialog"
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
    >
      Hi
    </div>
  )
}

export function lock(close: () => void) {
  document.body.style.overflow = 'hidden'
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close()
  })
}
