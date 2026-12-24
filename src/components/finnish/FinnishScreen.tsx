import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { NO_FILTERS, type CollectionSummary, type Filters } from '~/lib/shared/library'
import { libraryApi } from '../library-client'
import { Page } from '../shell/Page'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { MakeCollection } from '../words/Collections'
import { FilterBar } from '../words/FilterBar'
import { fitting, seenWords } from '../words/filters'
import { NextChapter } from './NextChapter'
import { byDomain, settledWords } from './toc'

/** What was chosen last, so that going back from a chapter returns to the same list. In memory only. */
let left: Filters = NO_FILTERS

/** The table of contents of DESIGN.md 4.4. */
export function FinnishScreen() {
  const { state, retry } = useLoad('collections', () => libraryApi.listCollections(), true)
  const [filters, setFilters] = useState(() => left)
  const [now] = useState(() => Date.now())
  useEffect(() => {
    left = filters
  }, [filters])
  const all = state.status === 'ready' ? byDomain(state.data) : []
  const total = all.reduce((n, g) => n + g.chapters.length, 0)
  const bySeen = filters.order === 'seen'
  // By when they were seen, the chapters are one list: their domains would tear the order apart.
  const lists = bySeen ? [{ title: 'Recently seen first', chapters: all.flatMap((g) => g.chapters) }] : all
  const groups = lists.map((g) => ({ ...g, chapters: fitting(g.chapters, filters) })).filter((g) => g.chapters.length > 0)
  const shown = groups.reduce((n, g) => n + g.chapters.length, 0)

  return (
    <Page title="Finnish" aside={<MakeCollection kind="chapter" track="fi" />}>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && total === 0 && <p className="max-w-measure type-body text-ink-muted">There are no chapters yet.</p>}
      {state.status === 'ready' && <NextChapter collections={state.data} className="mb-2" />}
      {total > 0 && (
        <div className="mb-6">
          <FilterBar value={filters} onChange={setFilters} words={{ fresh: 'Not started', usual: 'Course order' }}>
            <p role="status" className="type-data text-ink-muted">
              {shown === 0 ? 'No chapter fits these filters.' : shown === total ? `${total} chapters` : `${shown} of ${total} chapters`}
            </p>
          </FilterBar>
        </div>
      )}
      <div className="flex flex-col gap-12">
        {groups.map((group) => (
          <section key={group.title}>
            <h2 className="border-b border-border-strong pb-2 type-heading">{group.title}</h2>
            <ul>
              {group.chapters.map((chapter) => (
                <li key={chapter.id}>
                  <Row chapter={chapter} seen={bySeen ? seenWords(chapter.seenAt, now) : null} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {total > 0 && (
        <p className="mt-12 max-w-measure type-body text-ink-muted">The course is strong through B1 and introduces B2 to C1. No Finnish speaker has read it yet.</p>
      )}
    </Page>
  )
}

function Row({ chapter, seen }: { chapter: CollectionSummary; seen: string | null }) {
  return (
    <Link
      to="/finnish/$id"
      params={{ id: chapter.id }}
      className="flex min-h-target flex-col gap-x-6 border-b border-border py-3 sm:flex-row sm:items-baseline sm:justify-between pointer-fine:hover:bg-surface"
    >
      <span className="type-reading">{chapter.title}</span>
      <span className="flex shrink-0 flex-wrap gap-x-4 type-data text-ink-muted">
        {seen ? <span>{seen}</span> : chapter.started && <span className="text-ink">started</span>}
        <span>{settledWords(chapter)}</span>
        {chapter.cefr && <span>{chapter.cefr}</span>}
      </span>
    </Link>
  )
}
