import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import type { DoubtfulHit } from '~/lib/shared/library'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Forms } from '../review/Forms'
import { Page } from '../shell/Page'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { HitLine, NoteLink } from './NoteList'

/** REQ-022: every item in doubt in one place, the user's own marks first. */
export function DoubtfulScreen() {
  const { state, retry, set } = useLoad('doubtful', () => libraryApi.listDoubtful(), true)
  const [said, setSaid] = useState('')
  const all = state.status === 'ready' ? state.data : []
  const marked = all.filter((n) => n.doubtful)
  const unsure = all.filter((n) => !n.doubtful)

  const unmark = async (id: string, lemma: string) => {
    const result = await call(() => libraryApi.markDoubt({ data: { id, note: null } }))
    if (!result.ok) return setSaid(result.error.message)
    set(all.flatMap((n) => (n.id !== id ? [n] : n.authorDoubt ? [{ ...n, doubtful: false, doubtNote: null }] : [])))
    setSaid(`Mark taken off ${lemma}.`)
    // The row and its button are gone.
    document.getElementById('content')?.focus()
  }

  return (
    <Page title="Doubtful items">
      <p className="mb-4">
        <Link to="/words" className="inline-flex min-h-target items-center type-ui underline underline-offset-4">
          All words
        </Link>
      </p>
      <p role="status" className="type-data text-ink-muted">
        {said}
      </p>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && (
        <div className="flex flex-col gap-12">
          <section aria-labelledby="marked">
            <h2 id="marked" className="border-b border-border-strong pb-2 type-heading">
              Marked by you
            </h2>
            {marked.length === 0 && <p className="mt-3 max-w-measure type-body text-ink-muted">Nothing is marked. In review and on an item’s page, D marks what you doubt.</p>}
            <ul>
              {marked.map((note) => (
                <Row key={note.id} note={note}>
                  <Button className="-ml-2" onClick={() => void unmark(note.id, note.lemma)}>
                    Take the mark off
                    <span className="sr-only">
                      : <span lang={note.track}>{note.lemma}</span>
                    </span>
                  </Button>
                </Row>
              ))}
            </ul>
          </section>
          {unsure.length > 0 && (
            <section aria-labelledby="unsure">
              <h2 id="unsure" className="border-b border-border-strong pb-2 type-heading">
                The author was not sure
              </h2>
              <p className="my-3 max-w-measure type-body text-ink-muted">Questions for someone who speaks the language.</p>
              <ul>
                {unsure.map((note) => (
                  <Row key={note.id} note={note} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Page>
  )
}

function Row({ note, children }: { note: DoubtfulHit; children?: ReactNode }) {
  return (
    <li className="border-b border-border py-2">
      <NoteLink note={note} className="flex min-h-target flex-wrap items-baseline gap-x-4">
        <HitLine note={note} labels={false} />
      </NoteLink>
      {note.doubtNote && (
        <p className="max-w-measure type-body">
          <span className="text-ink-muted">Your reason: </span>
          {note.doubtNote}
        </p>
      )}
      {note.authorDoubt && (
        <p className="max-w-measure type-body">
          <span className="text-ink-muted">The author’s question: </span>
          <Forms text={note.authorDoubt} lang={note.track} />
        </p>
      )}
      {children}
    </li>
  )
}
