import { useEffect, useRef } from 'react'

type Props<T extends Record<string, unknown>> = { items: T[]; onClose: () => void }

export default function Drawer<T extends Record<string, unknown>>({ items, onClose }: Props<T>) {
  const dlg = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <dialog
      ref={dlg}
      onClick={(e) => {
        if (e.target === e.currentTarget) dlg.current?.close()
      }}
    >
      <ul>
        {items.map((item, i) => <li key={i}>{String(item.label)}</li>)}
      </ul>
    </dialog>
  )
}
