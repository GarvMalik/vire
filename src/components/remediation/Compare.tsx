import type { Piece } from '~/lib/shared/remediation'
import type { StudyCard } from '~/lib/shared/study'
import { Forms } from '../review/Forms'
import type { Typed } from '../review/machine'
import { differs } from './words'

/**
 * What was written over what was expected, on one left edge. Changed characters are underlined, and
 * the change is named; colour only supports this (DESIGN.md 4.3).
 */
export function Compare({ card, typed }: { card: StudyCard; typed: Typed | null }) {
  const { answer } = card
  const wrong = typed?.check?.verdict === 'mismatch' ? typed : null
  // Two choices are whole words of their own: letters they do not share say nothing.
  const found = typed?.how === 'chosen' ? null : (wrong?.check?.comparison ?? null)
  const register = found?.kind === 'register'
  const mark = register ? 'decoration-ochre' : 'decoration-terracotta'
  const expected = answer.register ? (answer.register === 'spoken' ? 'Spoken' : 'Standard') : 'Expected'
  const reason = wrong?.check?.reason ?? (register ? differs(card, found.label) : null)
  return (
    <>
      <dl className="grid grid-cols-1 gap-y-1 sm:grid-cols-answer sm:items-baseline sm:gap-x-4 sm:gap-y-3">
        {typed && (
          <>
            <dt className="type-data text-ink-subtle">{typed.how === 'chosen' ? 'You chose' : 'You wrote'}</dt>
            <dd lang={answer.lang} className="type-reading">
              {found ? <Pieces pieces={found.typed} mark={mark} /> : typed.text}
            </dd>
          </>
        )}
        <dt className={`type-data text-ink-subtle ${typed ? 'mt-2 sm:mt-0' : ''}`}>{expected}</dt>
        <dd lang={answer.lang} className="type-reading">
          {found ? <Pieces pieces={found.expected} mark={mark} /> : answer.display}
        </dd>
      </dl>
      {found?.label && (
        <p className="mt-3 type-data text-ink">
          <span className="sr-only">What differs: </span>
          {found.label}
        </p>
      )}
      {reason && (
        <p className="mt-2 type-body">
          <Forms text={reason} lang={card.track} />
        </p>
      )}
      {answer.form && (
        <p className="mt-2 type-data text-ink-muted">
          <Forms text={answer.form} lang={card.track} italic={false} />
        </p>
      )}
    </>
  )
}

/** An underline cannot be heard, so the marked runs are also listed for a screen reader. */
function Pieces({ pieces, mark }: { pieces: Piece[]; mark: string }) {
  const changed = pieces.filter((p) => p.changed && p.text.trim() !== '').map((p) => p.text)
  return (
    <>
      {pieces.map((piece, i) =>
        piece.changed ? (
          <span key={i} className={`underline decoration-2 underline-offset-4 ${mark}`}>
            {piece.text}
          </span>
        ) : (
          <span key={i}>{piece.text}</span>
        ),
      )}
      {changed.length > 0 && <span className="sr-only">, marked: {changed.join(', ')}</span>}
    </>
  )
}
