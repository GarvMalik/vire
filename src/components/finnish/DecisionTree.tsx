import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ReferenceTable } from '~/lib/shared/content'
import { useShortcuts } from '../keys/KeyboardProvider'
import { Forms } from '../review/Forms'
import { Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { decisionSteps, walk } from './decision'

/** Four yes or no questions that open in turn (DESIGN.md 4.4). `1` is yes and `2` is no. */
export function DecisionTree({ table }: { table: ReferenceTable }) {
  const steps = decisionSteps(table)
  const [answers, setAnswers] = useState<boolean[]>([])
  const { open, result } = walk(steps, answers)
  const next = useRef<HTMLButtonElement>(null)
  const outcome = useRef<HTMLParagraphElement>(null)
  const moved = useRef(false)

  useEffect(() => {
    if (!moved.current) return
    ;(outcome.current ?? next.current)?.focus()
  }, [answers])

  const answer = (yes: boolean) => {
    moved.current = true
    setAnswers((a) => (walk(steps, a).open === null ? a : [...a, yes]))
  }

  useShortcuts((command) => {
    if (command.type !== 'grade' || command.grade > 2 || open === null) return false
    answer(command.grade === 1)
    return true
  })

  /** Arrows move between Yes and No. */
  const arrows = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    const both = [...(event.currentTarget.parentElement?.querySelectorAll('button') ?? [])]
    both.find((b) => b !== event.currentTarget)?.focus()
  }

  return (
    <section aria-labelledby="decision" className="mt-12">
      <h3 id="decision" className="type-heading">
        Which object? Ask in turn
      </h3>
      <ol className="mt-4 border-t border-border-strong">
        {steps.slice(0, answers.length + (open === null ? 0 : 1)).map((step, i) => (
          <li key={i} className="border-b border-border py-4">
            <p id={`step-${i}`} className="type-reading">
              <span className="mr-3 type-data text-ink-muted">{i + 1}</span>
              {step.question}
            </p>
            {step.example && (
              <p lang="fi" className="type-body text-ink-muted">
                {step.example.replaceAll('|', '')}
              </p>
            )}
            {i === open ? (
              <div role="group" aria-labelledby={`step-${i}`} className="mt-3 flex gap-4">
                <Button ref={next} variant="secondary" onKeyDown={arrows} aria-keyshortcuts="1" onClick={() => answer(true)}>
                  Yes <Kbd single>1</Kbd>
                </Button>
                <Button variant="secondary" onKeyDown={arrows} aria-keyshortcuts="2" onClick={() => answer(false)}>
                  No <Kbd single>2</Kbd>
                </Button>
              </div>
            ) : (
              <p className="mt-1 type-ui">{answers[i] ? 'Yes' : 'No'}</p>
            )}
          </li>
        ))}
      </ol>
      {result !== null && (
        <p ref={outcome} tabIndex={-1} data-quiet-focus className="mt-4 max-w-measure type-reading">
          <Forms text={result} lang="fi" />
        </p>
      )}
      {answers.length > 0 && (
        <Button
          className="mt-2"
          onClick={() => {
            moved.current = true
            setAnswers([])
          }}
        >
          Start again
        </Button>
      )}
    </section>
  )
}
