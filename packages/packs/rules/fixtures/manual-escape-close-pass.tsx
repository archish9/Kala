import { Popover } from '@radix-ui/react-popover'

export function Search({ setQ }: { setQ: (v: string) => void }) {
  return (
    <input
      onKeyDown={(e) => {
        if (e.key === 'Escape') setQ('')
      }}
    />
  )
}

export function Menu({ setOpen }: { setOpen: (v: boolean) => void }) {
  return (
    <ul role="menu">
      <Popover onKeyDown={(e: any) => { if (e.key === 'Escape') setOpen(false) }}>x</Popover>
    </ul>
  )
}
