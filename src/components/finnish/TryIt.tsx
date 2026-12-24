import { useId } from 'react'
import type { GapExercise } from '~/lib/shared/practice'
import { Gap } from './Gap'

/** One question about the section just read (R7.3.3). It is optional, and nothing about it is kept. */
export function TryIt({ chapterId, exercise }: { chapterId: string; exercise: GapExercise }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="mt-6 border-t border-border-strong pt-4">
      <h3 id={id} className="type-ui">
        Try it
      </h3>
      {exercise.readBy === undefined && <p className="mt-1 mb-2 type-data text-ink-muted">No Finnish speaker has read this sentence yet.</p>}
      <Gap chapterId={chapterId} exercise={exercise} />
    </div>
  )
}
