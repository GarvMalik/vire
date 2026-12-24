import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { ReviewScreen } from '~/components/review/ReviewScreen'
import type { ReviewScope } from '~/components/review/useReview'
import type { CramPreset, PracticeMode } from '~/lib/shared/study'

const uuid = z.uuid()

type ReviewSearch = {
  drill?: string
  collection?: string
  mode?: PracticeMode
  preset?: CramPreset
  section?: number
  maxNew?: number
  note?: string
}

// Rendered in the browser only: a server-rendered card would carry its answer in the page (REQ-006).
export const Route = createFileRoute('/review')({
  validateSearch: (search: Record<string, unknown>): ReviewSearch => {
    const out: ReviewSearch = {}
    if (typeof search.drill === 'string') out.drill = search.drill
    const collection = uuid.safeParse(search.collection).data
    if (collection) out.collection = collection
    if (search.mode === 'scheduled' || search.mode === 'cram') out.mode = search.mode
    if (search.preset === 'all' || search.preset === 'shakiest' || search.preset === 'recent_lapses') out.preset = search.preset
    const sec = Number(search.section)
    if (Number.isInteger(sec) && sec >= 1 && sec <= 20) out.section = sec
    const maxNew = Number(search.maxNew)
    if (Number.isInteger(maxNew) && maxNew >= 0 && maxNew <= 100) out.maxNew = maxNew
    const note = uuid.safeParse(search.note).data
    if (note) out.note = note
    return out
  },
  head: () => ({ meta: [{ title: 'Review · Vire' }] }),
  ssr: false,
  component: Review,
})

function Review() {
  const search = Route.useSearch()
  const scope: ReviewScope = search.collection
    ? {
        kind: 'scoped',
        collectionId: search.collection,
        practiceMode: search.mode ?? 'scheduled',
        ...(search.preset ? { preset: search.preset } : {}),
        ...(search.section !== undefined ? { sectionIndex: search.section } : {}),
        ...(search.maxNew !== undefined ? { maxNew: search.maxNew } : {}),
        ...(search.note ? { noteId: search.note } : {}),
      }
    : search.drill
      ? { kind: 'contrast', setId: search.drill }
      : { kind: 'today' }
  const key = JSON.stringify(scope)
  return <ReviewScreen key={key} scope={scope} />
}
