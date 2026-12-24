import type { ReactNode } from 'react'
import type { Example, Register, Turn } from '~/lib/shared/card'
import { PlayButtons } from '../audio/Play'
import { Gloss } from '../review/Forms'

/** One line of a conversation, in the register in use. It is heard as it is spoken, whichever is on show (REQ-011). */
export function Line({ line, register, name, first = false }: { line: Example; register: Register; name: string; /** `A` plays this one before the others on the page. */ first?: boolean }) {
  return (
    <div data-say-scope={first ? 'first' : ''} className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p lang="fi" className="type-reading">
          {register === 'spoken' && line.spoken ? line.spoken : line.standard}
        </p>
        {line.gloss && (
          <p className="type-body text-ink-muted">
            <Gloss text={line.gloss} lang="fi" />
          </p>
        )}
      </div>
      <span className="shrink-0">
        <PlayButtons text={line.spoken ?? line.standard} lang="fi" name={name} />
      </span>
    </div>
  )
}

/** The turns of a conversation, one below the other, each with who says it (REQ-034). */
export function Dialogue({ turns, register, from = 1, label, children }: { turns: readonly Turn[]; register: Register; /** The number of the first turn, where the rest stands elsewhere. */ from?: number; label: string; children?: ReactNode }) {
  return (
    <ol aria-label={label} start={from} className="flex flex-col gap-4">
      {turns.map((turn, i) => (
        <li key={i} className={turn.who === 'you' ? 'border-l-2 border-border-strong pl-3' : ''}>
          <p className="type-data text-ink-subtle">{turn.who === 'you' ? 'You' : 'They'}</p>
          <Line line={turn} register={register} name={`turn ${from + i}`} />
        </li>
      ))}
      {children}
    </ol>
  )
}
