import { useEffect, useRef, useState } from 'react'
import { createFocusTrap } from 'focus-trap'

export default function SignInOverlay() {
  const [open, setOpen] = useState(true)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open || !panel.current) return
    const trap = createFocusTrap(panel.current)
    trap.activate()
    document.body.style.overflow = 'hidden'
    return () => trap.deactivate()
  }, [open])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') setOpen(false)
  }

  return (
    <>
      <div ref={panel} role="dialog" aria-modal="true" onKeyDown={onKeyDown}>
        <input type="password" name="password" />
      </div>
      <dialog
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close()
        }}
      >
        <p>Session expired</p>
      </dialog>
    </>
  )
}
