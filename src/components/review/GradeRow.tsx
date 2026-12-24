import { GRADES, type Grade } from '~/lib/shared/scheduling'
import { longInterval, shortInterval } from './format'
import { GRADE_WORDS } from './machine'

const ACCENT: Record<Grade, string> = { 1: 'text-terracotta', 2: 'text-ochre', 3: 'text-fjord', 4: 'text-pine' }

/** Four equal text buttons. No fill and no motion: pressing Good is not made nicer than the rest. */
export function GradeRow({
  intervals,
  suggested,
  chosen,
  allowed,
  onGrade,
  hideIntervals = false,
}: {
  intervals: Record<Grade, number>
  suggested: Grade | null
  /** Pressed and not saved yet: waiting for the grade before it, or for another try. */
  chosen: Grade | null
  allowed: (grade: Grade) => boolean
  onGrade: (grade: Grade) => void
  /** Omitted in Lane B cram drills where grading never modifies FSRS schedule (R8.3.4). */
  hideIntervals?: boolean
}) {
  const marked = chosen ?? suggested
  return (
    <div role="group" aria-label="How well did you remember it?" className="grid grid-cols-4 divide-x divide-border">
      {GRADES.map((grade) => (
        <button
          key={grade}
          type="button"
          onClick={() => onGrade(grade)}
          aria-disabled={!allowed(grade)}
          aria-keyshortcuts={String(grade)}
          aria-pressed={chosen === null ? undefined : chosen === grade}
          className={`flex min-h-24 min-w-0 flex-col items-center justify-center border-t-2 pointer-fine:hover:bg-surface aria-disabled:cursor-default ${marked === grade ? 'border-t-ink bg-surface' : 'border-t-transparent'}`}
        >
          <span aria-hidden="true" className="type-hint text-ink-subtle pointer-coarse:hidden single-off:hidden">
            {grade}
          </span>
          {/* A grade that cannot be given now loses its colour. */}
          <span className={`type-ui ${allowed(grade) ? ACCENT[grade] : 'text-ink-subtle'}`}>{GRADE_WORDS[grade]}</span>
          {!hideIntervals && (
            <>
              {' '}
              <span className={`type-data ${allowed(grade) ? 'text-ink-muted' : 'text-ink-subtle'}`}>{shortInterval(intervals[grade])}</span>
              {/* Added after the visible words, so that the name starts with what is on screen. */}
              <span className="sr-only">, next in {longInterval(intervals[grade])}</span>
            </>
          )}
          {/* Every column gets the line when one does, so that the words stay level. */}
          {marked === grade ? (
            <span className="type-hint text-ink">
              {' '}
              {chosen === null ? 'suggested' : 'chosen'}
            </span>
          ) : (
            marked !== null && (
              <span aria-hidden="true" className="type-hint">
                {'\u00a0'}
              </span>
            )
          )}
        </button>
      ))}
    </div>
  )
}
