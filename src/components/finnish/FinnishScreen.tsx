import { Link } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { NO_FILTERS, type CollectionSummary, type Filters } from '~/lib/shared/library'
import { libraryApi } from '../library-client'
import { Page } from '../shell/Page'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { MakeCollection } from '../words/Collections'
import { FilterBar } from '../words/FilterBar'
import { filterCount, fitting, seenWords } from '../words/filters'
import { NextChapter } from './NextChapter'
import { byDomain, nextChapter, settledWords } from './toc'

/** What was chosen last, so that going back from a chapter returns to the same list. In memory only. */
let left: Filters = NO_FILTERS
/** Last domain the learner opened, so returning to /finnish keeps it expanded (R8.3.3). */
let lastDomain: string | null = null

/** Collapsible Finnish domain index (DESIGN.md 4.4, R8.3.3). */
export function FinnishScreen() {
  const { state, retry } = useLoad('collections', () => libraryApi.listCollections(), true)
  const [filters, setFilters] = useState(() => left)
  const [now] = useState(() => Date.now())
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [overrideAll, setOverrideAll] = useState<boolean | null>(null)
  useEffect(() => {
    left = filters
  }, [filters])

  const all = state.status === 'ready' ? byDomain(state.data) : []
  const total = all.reduce((n, g) => n + g.chapters.length, 0)
  const bySeen = filters.order === 'seen'
  const hasActiveFilters = filterCount({ ...filters, order: 'usual' }) > 0
  // By when they were seen, the chapters are one list: their domains would tear the order apart (Choice #8).
  const lists = bySeen ? [{ title: 'Recently seen first', chapters: all.flatMap((g) => g.chapters) }] : all
  const groups = lists.map((g) => ({ ...g, chapters: fitting(g.chapters, filters) })).filter((g) => g.chapters.length > 0)
  const shown = groups.reduce((n, g) => n + g.chapters.length, 0)

  const suggested = state.status === 'ready' ? nextChapter(state.data) : null
  const defaultDomain =
    lastDomain && groups.some((g) => g.title === lastDomain)
      ? lastDomain
      : suggested
        ? (groups.find((g) => g.chapters.some((c) => c.id === suggested.id))?.title ?? groups[0]?.title ?? null)
        : (groups[0]?.title ?? null)

  const isGroupOpen = (title: string): boolean => {
    if (bySeen || hasActiveFilters) return true
    if (title in expanded) return Boolean(expanded[title])
    if (overrideAll !== null) return overrideAll
    return title === defaultDomain
  }

  const allOpen = !bySeen && groups.length > 0 && groups.every((g) => isGroupOpen(g.title))

  const toggleAll = () => {
    const next = !allOpen
    setExpanded({})
    setOverrideAll(next)
  }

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
            {!bySeen && groups.length > 1 && !hasActiveFilters && (
              <Button onClick={toggleAll}>{allOpen ? 'Collapse all' : 'Expand all'}</Button>
            )}
          </FilterBar>
        </div>
      )}
      {bySeen ? (
        <div className="flex flex-col gap-12">
          {groups.map((group) => (
            <section key={group.title}>
              <h2 className="border-b border-border-strong pb-2 type-heading">{group.title}</h2>
              <ul>
                {group.chapters.map((chapter) => (
                  <li key={chapter.id}>
                    <Row chapter={chapter} seen={seenWords(chapter.seenAt, now)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="border-b border-border-strong">
          {groups.map((group) => (
            <DomainAccordion
              key={group.title}
              title={group.title}
              chapters={group.chapters}
              open={isGroupOpen(group.title)}
              onToggle={() => {
                const next = !isGroupOpen(group.title)
                if (next) lastDomain = group.title
                setExpanded((prev) => ({ ...prev, [group.title]: next }))
              }}
              onVisit={() => {
                lastDomain = group.title
              }}
            />
          ))}
        </div>
      )}
      {total > 0 && (
        <p className="mt-12 max-w-measure type-body text-ink-muted">The course is strong through B1 and introduces B2 to C1. No Finnish speaker has read it yet.</p>
      )}
    </Page>
  )
}

function DomainAccordion({
  title,
  chapters,
  open,
  onToggle,
  onVisit,
}: {
  title: string
  chapters: readonly CollectionSummary[]
  open: boolean
  onToggle: () => void
  onVisit: () => void
}) {
  const panelId = useId()
  const settled = chapters.reduce((sum, c) => sum + c.settled, 0)
  const total = chapters.reduce((sum, c) => sum + c.total, 0)
  return (
    <section className="border-t border-border-strong">
      <h2 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-target w-full items-center justify-between gap-4 py-3 text-left pointer-fine:hover:text-fjord"
        >
          <span className="min-w-0">
            <span className="block type-heading text-ink">{title}</span>
            <span className="block type-data text-ink-muted">
              {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} · {settled} of {total} settled
            </span>
          </span>
          <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 text-ink-muted ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>
      {open && (
        <ul id={panelId} className="pb-4">
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <Row chapter={chapter} seen={null} onVisit={onVisit} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Row({ chapter, seen, onVisit }: { chapter: CollectionSummary; seen: string | null; onVisit?: () => void }) {
  return (
    <Link
      to="/finnish/$id"
      params={{ id: chapter.id }}
      onClick={onVisit}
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
