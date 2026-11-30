import Modal from 'react-modal'
import FocusTrap from 'focus-trap-react'
import { disableBodyScroll } from 'body-scroll-lock'
import ReactModal, { setAppElement } from 'react-modal'

export function Screen() {
  disableBodyScroll(document.body)
  return (
    <Modal isOpen>
      <FocusTrap>
        <p>Hello</p>
      </FocusTrap>
    </Modal>
  )
}
