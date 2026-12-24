import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { NoteHit } from '~/lib/shared/library'
import { Gloss } from '../review/Forms'
import { seenWords } from './filters'

/** Without `labels` where the whole list is about doubt, and the words would only say so again. With `now`, it says when the item was last seen. */
export function HitLine({ note, labels = true, now }: { note: NoteHit; labels?: boolean; now?: number | undefined }) {
  return (
    <>
      {/* As wide as its longest word at least, so that the right side goes below it and never over it. */}
      <span className="flex max-w-full flex-1 flex-wrap items-baseline gap-x-4 wrap-break-word">
        <span lang={note.track} className="type-reading">
          {note.lemma}
        </span>
        {note.gloss && (
          <span className="type-body text-ink-muted">{note.kind === 'concept' ? note.gloss : <Gloss text={note.gloss} lang={note.track} />}</span>
        )}
      </span>
      <span className="flex flex-wrap gap-x-3 type-data text-ink-muted">
        {now !== undefined && <span>{seenWords(note.seenAt, now)}</span>}
        {labels && note.doubtful && <span>doubtful</span>}
        {labels && note.unsure && !note.doubtful && <span>in doubt</span>}
        {labels && note.reviewStatus === 'needs-review' && !note.unsure && !note.doubtful && <span>not read yet</span>}
        {note.cefr && <span>{note.cefr}</span>}
      </span>
    </>
  )
}

/** An item of a deck stands under Decks, a Finnish one under Words, wherever the link is. */
export function NoteLink({ note, className, children, ...rest }: { note: Pick<NoteHit, 'id' | 'track'>; className: string; lang?: string; children: ReactNode }) {
  return (
    <Link to={note.track === 'en' ? '/decks/$id' : '/words/$id'} params={{ id: note.id }} className={className} {...rest}>
      {children}
    </Link>
  )
}

/** One ruled column, each row a link to the item. */
export function NoteList({ notes, label, now }: { notes: NoteHit[]; label: string; now?: number | undefined }) {
  return (
    <ul aria-label={label} className="border-t border-border-strong">
      {notes.map((note) => (
        <li key={note.id} className="border-b border-border">
          <NoteLink note={note} className="flex min-h-target flex-wrap items-baseline gap-x-4 py-2 pointer-fine:hover:bg-surface">
            <HitLine note={note} now={now} />
          </NoteLink>
        </li>
      ))}
    </ul>
  )
}
