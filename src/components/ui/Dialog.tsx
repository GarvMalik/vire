import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useShortcuts } from '../keys/KeyboardProvider'
import { Button } from './Button'

/** A layer above the page. The native modal dialog keeps focus inside and the page behind inert. */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const heading = useId()

  useShortcuts((command) => {
    if (command.type !== 'close') return false
    onClose()
    return true
  }, 'open')

  useEffect(() => {
    const dialog = ref.current
    const from = document.activeElement
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[data-first-focus]')?.focus()
    return () => {
      dialog?.close()
      if (from instanceof HTMLElement && from.isConnected) from.focus()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-0 mx-auto h-dvh max-h-none w-full max-w-none overflow-y-auto bg-elevated p-5 text-ink lg:mt-palette-top lg:h-fit lg:max-h-drawer-tall lg:w-palette lg:rounded-md lg:border lg:border-border lg:p-8 lg:shadow-layer"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 id={heading} className="type-heading">
          {title}
        </h2>
        <Button onClick={onClose} aria-label="Close">
          <X size={18} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>
      {children}
    </dialog>
  )
}
