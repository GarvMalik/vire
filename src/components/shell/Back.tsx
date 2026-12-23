import { Link, useCanGoBack, useRouter } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { BUTTON } from '../ui/Button'

/** The pages in the main navigation. Every other page is under one of them, and has a way back. */
export type Above = '/' | '/finnish' | '/words' | '/decks' | '/memory'

export const BackIcon = () => <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />

/** Leads to the page the reader came from. Who came by an address has none in Vire, and gets the page above. */
export function Back({ to }: { to: Above }) {
  const router = useRouter()
  const canGoBack = useCanGoBack()
  return (
    <p className="mb-2">
      <Link
        to={to}
        onClick={(event) => {
          // Another tab opens at the page above, and nothing changes here.
          if (!canGoBack || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          router.history.back()
        }}
        className={BUTTON.quiet}
      >
        <BackIcon />
        Back
      </Link>
    </p>
  )
}
