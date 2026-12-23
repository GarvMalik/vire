import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { NoteHit } from '~/lib/shared/library'
import { Gloss } from '../review/Forms'

/** Without `labels` where the whole list is about doubt, and the words would only say so again. */
export function HitLine({ note, labels = true }: { note: NoteHit; labels?: boolean }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4">
        <span lang={note.track} className="type-reading">
          {note.lemma}
        </span>
        {note.gloss && (
          <span className="type-body text-ink-muted">{note.kind === 'concept' ? note.gloss : <Gloss text={note.gloss} lang={note.track} />}</span>
        )}
      </span>
      <span className="flex shrink-0 gap-3 type-data text-ink-muted">
        {labels && note.doubtful && <span>doubtful</span>}
        {labels && note.reviewStatus === 'needs-review' && <span>unchecked</span>}
        {note.cefr && <span>{note.cefr}</span>}
      </span>
    </>
  )
}

/** An English item stands under English, every other one under Words, wherever the link is. */
export function NoteLink({ note, className, children, ...rest }: { note: Pick<NoteHit, 'id' | 'track'>; className: string; lang?: string; children: ReactNode }) {
  return (
    <Link to={note.track === 'en' ? '/english/$id' : '/words/$id'} params={{ id: note.id }} className={className} {...rest}>
      {children}
    </Link>
  )
}

/** One ruled column, each row a link to the item. */
export function NoteList({ notes, label }: { notes: NoteHit[]; label: string }) {
  return (
    <ul aria-label={label} className="border-t border-border-strong">
      {notes.map((note) => (
        <li key={note.id} className="border-b border-border">
          <NoteLink note={note} className="flex min-h-target items-baseline gap-4 py-2 pointer-fine:hover:bg-surface">
            <HitLine note={note} />
          </NoteLink>
        </li>
      ))}
    </ul>
  )
}
