import { useEffect, useRef } from 'react'
import { PlayButtons } from '../audio/Play'
import { Forms } from '../review/Forms'
import { Button } from '../ui/Button'

/** The answer of an exercise under what was written, its rule, and the way on. It takes the focus, since what had it is gone. */
export function Solution({ sentence, written = null, verdict, rule, also = [], next }: { sentence: string; written?: string | null; verdict: string | null; rule: string; also?: string[]; next: { label: string; go: () => void } | null }) {
  const start = useRef<HTMLDivElement>(null)
  useEffect(() => start.current?.focus(), [])
  return (
    <div ref={start} tabIndex={-1} data-quiet-focus role="group" aria-label={verdict ? `${verdict} The answer` : 'The answer'} className="mt-4 border-t border-border-strong pt-4">
      {verdict && <p className="mb-1 type-data text-ink">{verdict}</p>}
      {written && (
        <>
          <p className="type-data text-ink-muted">You wrote</p>
          <p lang="fi" className="mb-3 type-reading">
            {written}
          </p>
          <p className="type-data text-ink-muted">Expected</p>
        </>
      )}
      <p lang="fi" className="type-reading">
        {sentence}
      </p>
      <PlayButtons text={sentence} lang="fi" name="the answer" />
      <p className="mt-2 max-w-measure type-body">
        <Forms text={rule} lang="fi" />
      </p>
      {also.length > 0 && (
        <>
          <p className="mt-4 type-data text-ink-muted">Also right</p>
          <ul lang="fi">
            {also.map((text) => (
              <li key={text} className="type-body">
                {text}
              </li>
            ))}
          </ul>
        </>
      )}
      {next && (
        <Button variant="secondary" className="mt-4" onClick={next.go}>
          {next.label}
        </Button>
      )}
    </div>
  )
}
