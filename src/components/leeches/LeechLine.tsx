import { Link } from '@tanstack/react-router'
import { BUTTON } from '../ui/Button'

/** One plain line, and the way to the wizard. Nothing when there are none. */
export function LeechLine({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <p className="mt-6 flex flex-wrap items-center justify-between gap-x-4 type-body">
      <span>{count === 1 ? '1 card keeps slipping.' : `${count} cards keep slipping.`}</span>
      <Link to="/leeches" className={`${BUTTON.quiet} underline`}>
        {count === 1 ? 'Change how it asks' : 'Change how they ask'}
      </Link>
    </p>
  )
}
