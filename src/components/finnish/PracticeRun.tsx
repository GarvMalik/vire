import { useState } from 'react'
import type { Practice } from '~/lib/shared/practice'
import { Build } from './Build'
import { Gap } from './Gap'

/**
 * Exercises one after another. Nothing is counted and nothing is kept (REQ-035).
 * `end`: what follows the last one. Without it they start again. `focus`: take the focus from the start.
 */
export function PracticeRun({ chapterId, items, end = null, focus = false }: { chapterId: string; items: Practice[]; end?: { label: string; go: () => void } | null; focus?: boolean }) {
  /** `turn` starts an exercise afresh when it comes up again. */
  const [{ at, turn }, setAt] = useState({ at: 0, turn: 0 })
  const item = items[at]
  if (!item) return null
  const { exercise, cardId } = item
  const last = at === items.length - 1
  const next = last && end ? end : { label: last ? 'Start again' : 'Next sentence', go: () => setAt({ at: last ? 0 : at + 1, turn: turn + 1 }) }
  const shared = { chapterId, next, focus: focus || turn > 0 }
  const count = items.length > 1 ? `${at + 1} of ${items.length}` : null
  const unread = cardId === null && exercise.readBy === undefined ? 'No Finnish speaker has read this sentence yet.' : null
  return (
    <>
      {(count || unread) && <p className="mb-3 type-data text-ink-muted">{[count, unread].filter(Boolean).join('. ')}</p>}
      {exercise.kind === 'build' ? <Build key={turn} build={exercise} {...shared} /> : <Gap key={turn} exercise={exercise} cardId={cardId} {...shared} />}
    </>
  )
}
