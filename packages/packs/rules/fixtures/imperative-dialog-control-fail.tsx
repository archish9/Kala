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
