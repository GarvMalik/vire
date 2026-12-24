import { Download as Icon } from 'lucide-react'
import { useRef, useState } from 'react'
import { readyOrWhy } from '../call'
import { BUTTON } from '../ui/Button'

/** A link that saves a file. A download that fails says nothing on the page, so the server is asked first. */
export function Download({ href, label }: { href: string; label: string }) {
  const [error, setError] = useState('')
  /** The server has just said that it would answer, so this click may go ahead. */
  const ready = useRef(false)
  async function check(link: HTMLAnchorElement) {
    const why = await readyOrWhy()
    setError(why ?? '')
    if (why) return
    ready.current = true
    link.click()
    ready.current = false
  }
  return (
    <div className="max-w-full sm:max-w-drawer sm:shrink-0">
      <a
        href={href}
        download
        className={`${BUTTON.secondary} flex-wrap sm:flex-nowrap sm:whitespace-nowrap`}
        onClick={(event) => {
          if (ready.current) return
          event.preventDefault()
          void check(event.currentTarget)
        }}
      >
        <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </a>
      {error && (
        <p role="alert" className="type-body text-terracotta">
          {error}
        </p>
      )}
    </div>
  )
}
