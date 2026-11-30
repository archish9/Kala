import { useRef } from 'react'

declare function track(e: unknown): void

export function Screen() {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <dialog ref={ref} onClick={(e) => { track(e); ref.current?.close() }}>
      Hi
    </dialog>
  )
}
