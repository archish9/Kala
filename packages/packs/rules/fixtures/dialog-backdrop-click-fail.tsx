import { useRef } from 'react'

export function Screen() {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <dialog ref={ref} onClick={(e) => e.target === ref.current && ref.current.close()}>
      Hi
    </dialog>
  )
}
