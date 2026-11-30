import { useRef } from 'react'

export function Screen() {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button onClick={() => ref.current!.showModal()}>Open</button>
      <dialog ref={ref}>Hi</dialog>
    </>
  )
}

declare function close(): void

/** `close()` alone counts here because the file holds a native <dialog>. */
export function Dismiss() {
  return (
    <>
      <button onClick={() => close()}>Dismiss</button>
      <dialog>Hi</dialog>
    </>
  )
}
