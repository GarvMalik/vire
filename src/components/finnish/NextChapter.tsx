import { Link } from '@tanstack/react-router'
import type { CollectionSummary } from '~/lib/shared/library'
import { nextChapter } from './toc'

/** One line that points to a chapter and locks nothing (R7.1.6). */
export function NextChapter({ collections, className = '' }: { collections: readonly CollectionSummary[]; className?: string }) {
  const next = nextChapter(collections)
  if (!next) return null
  return (
    <p className={`flex flex-wrap items-center gap-x-3 type-body ${className}`}>
      <span className="text-ink-muted">Next chapter:</span>
      <Link to="/finnish/$id" params={{ id: next.id }} className="inline-flex min-h-target items-center underline underline-offset-4">
        {next.title}
      </Link>
      <span className="type-data text-ink-muted">{next.cefr}</span>
    </p>
  )
}
