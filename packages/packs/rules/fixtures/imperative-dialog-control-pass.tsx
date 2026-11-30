import { useRef } from 'react'
import { Popover } from '@headlessui/react'

declare function save(): void
declare function useModal(): { close: () => void }
declare const ws: { close(): void }

export function Screen() {
  const ref = useRef<HTMLDivElement>(null)
  const { close } = useModal()
  return (
    <>
      <button onClick={() => { save(); ref.current!.focus() }}>Save</button>
      <button onClick={() => ws.close()}>Disconnect</button>
      <button onClick={() => window.close()}>Quit</button>
      <button onClick={() => close()}>Cancel</button>
      <Popover.Panel>
        {({ close: done }: { close: () => void }) => <button onClick={() => done()}>Done</button>}
      </Popover.Panel>
    </>
  )
}
