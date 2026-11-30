import { Dialog as Modal } from '@headlessui/react'
import * as Dialog from '@radix-ui/react-dialog'

export function Screen({ r }: { r: string }) {
  return (
    <>
      <dialog role="dialog">Native</dialog>
      <Modal role="dialog">Aliased headless</Modal>
      <Dialog.Content aria-modal="true">Radix</Dialog.Content>
      <div role={r}>Unknown role</div>
    </>
  )
}
