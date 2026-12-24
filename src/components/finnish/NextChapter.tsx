import { Link } from '@tanstack/react-router'
import type { CollectionSummary } from '~/lib/shared/library'
import { nextChapter } from './toc'

/** One line that points to a chapter and locks nothing (R7.1.6, R8.3.4). */
export function NextChapter({
  collections,
  className = '',
  showPractise = false,
}: {
  collections: readonly CollectionSummary[]
  className?: string
  showPractise?: boolean
}) {
  const next = nextChapter(collections)
  if (!next) return null
  return (
    <p className={`flex flex-wrap items-center gap-x-3 type-body ${className}`}>
      <span className="text-ink-muted">Next chapter:</span>
      <Link to="/finnish/$id" params={{ id: next.id }} className="inline-flex min-h-target items-center underline underline-offset-4">
        {next.title}
      </Link>
      <span className="type-data text-ink-muted">{next.cefr}</span>
      {showPractise && next.total > 0 && (
        <Link
          to="/review"
          search={{ collection: next.id, mode: 'scheduled', maxNew: 10 }}
          className="inline-flex min-h-target items-center type-ui text-fjord underline underline-offset-4"
        >
          Practise next chapter
        </Link>
      )}
    </p>
  )
}
