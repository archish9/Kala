import { useRef } from 'react'

declare function save(): void

export function Screen() {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button onClick={() => { save(); ref.current!.close() }}>Save</button>
      <dialog ref={ref}>Hi</dialog>
    </>
  )
}
