import * as Dialog from '@radix-ui/react-dialog'
import { useState } from 'react'
import clsx from 'clsx'
import type { Props } from 'react-modal'

export function Screen(_p: Props) {
  const [open] = useState(false)
  return (
    <Dialog.Root open={open}>
      <Dialog.Content className={clsx('p')}>Hello</Dialog.Content>
    </Dialog.Root>
  )
}
