import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { CAPTURE_LIMIT, type CaptureKind, type CaptureView } from '~/lib/shared/capture'
import type { NoteView } from '~/lib/shared/library'
import type { Result } from '~/lib/shared/result'
import { call } from '../call'
import { captureApi } from '../capture-client'
import { Button } from '../ui/Button'
import { TextArea } from '../ui/Field'
import { HitLine, NoteLink } from '../words/NoteList'
import { buildManual, buildNotes, editsFrom, EMPTY, manualCount, manualFrom, readKept, ticked, writeKept, type Kept } from './draft'
import { ManualFields, Suggested } from './Editors'

const KINDS: Record<CaptureKind, string> = {
  'fi-word': 'Finnish word',
  'fi-text': 'Finnish text',
  'en-item': 'English expression',
  concept: 'Grammar concept',
  link: 'Link',
}
const MATCHES = { exact: 'the same', lemma: 'the same base form', similar: 'similar' } as const
const cards = (n: number) => `${n} ${n === 1 ? 'card' : 'cards'}`

type Busy = 'recognise' | 'enrich' | 'accept' | null

/** Capture as in DESIGN.md 4.5, in the panel over a page and on its own page. */
export function CapturePanel() {
  const [kept, setKept] = useState<Kept>(EMPTY)
  const [view, setView] = useState<CaptureView | null>(null)
  const [open, setOpen] = useState<CaptureView[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<NoteView[] | null>(null)

  // What was typed is written down at once, and also read by requests that return later.
  const latest = useRef(kept)
  const alive = useRef(true)
  const keep = (part: Partial<Kept>) => {
    latest.current = { ...latest.current, ...part }
    setKept(latest.current)
    writeKept(latest.current)
  }

  const step = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    if (moved > 0) step.current?.focus()
  }, [moved])

  /** Shows a capture, keeping what was already typed about it. */
  const show = (next: CaptureView) => {
    const same = latest.current.id === next.id
    setView(next)
    keep({
      id: next.id,
      edits: next.status === 'ready' ? ((same && latest.current.edits) || editsFrom(next.suggestions)) : same ? latest.current.edits : null,
      manual: next.status === 'manual' ? ((same && latest.current.manual) || manualFrom(next)) : same ? latest.current.manual : null,
    })
  }

  const loadOpen = async () => {
    const result = await call(() => captureApi.listOpen())
    if (!alive.current || !result.ok) return
    setOpen(result.data)
    return result.data
  }

  useEffect(() => {
    alive.current = true
    latest.current = readKept()
    setKept(latest.current)
    void loadOpen().then((list) => {
      if (!list || latest.current.id === null) return
      const found = list.find((c) => c.id === latest.current.id)
      // Accepted or discarded elsewhere: the text stays, as something new.
      if (found) show(found)
      else keep({ id: null, edits: null, manual: null })
    })
    return () => {
      alive.current = false
    }
    // Once, on opening: `show` and `loadOpen` read only refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function run<T>(what: Busy, request: () => Promise<Result<T>>, done: (data: T) => void) {
    if (busy) return
    setBusy(what)
    setError('')
    const result = await call(request)
    if (!alive.current) return
    setBusy(null)
    if (!result.ok) return setError(`${result.error.message} Your text is kept.`)
    done(result.data)
    setMoved((n) => n + 1)
  }

  const text = kept.text.trim()
  const stale = view !== null && text !== view.text
  const current = view !== null && !stale ? view : null

  const lookUp = (kind: CaptureKind | null) => {
    if (!text) return setError('Type or paste something first.')
    keep({ kind })
    void run('recognise', () => captureApi.recognise({ data: { text, kind, id: latest.current.id } }), (next) => {
      keep({ edits: null })
      show(next)
    })
  }
  const enrich = () => {
    const id = latest.current.id
    if (id) void run('enrich', () => captureApi.enrich({ data: { id } }), (next) => {
      keep({ edits: null })
      show(next)
    })
  }
  const byHand = () => {
    if (!current) return
    keep({ manual: kept.manual ?? manualFrom(current) })
    setMoved((n) => n + 1)
  }

  const manual = current && kept.manual && current.status !== 'ready' ? kept.manual : null
  const edits = current?.status === 'ready' ? kept.edits : null
  const count = manual ? manualCount(manual) : edits ? ticked(edits) : 0

  const accept = () => {
    const id = latest.current.id
    if (!id || !current) return
    const built = manual ? buildManual(manual, current.kind) : edits ? buildNotes(edits) : null
    if (!built) return
    if (!built.ok) return setError(built.message)
    void run('accept', () => captureApi.accept({ data: { id, notes: built.notes, collectionId: null } }), (notes) => {
      latest.current = EMPTY
      writeKept(EMPTY)
      setKept(EMPTY)
      setView(null)
      setAdded(notes)
      void loadOpen()
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!current) return lookUp(kept.kind)
    if (manual || edits) return accept()
    if (current.status === 'recognised' || current.status === 'failed') return enrich()
  }

  const discard = async (id: string) => {
    const result = await call(() => captureApi.discard({ data: { id } }))
    if (!alive.current) return
    if (!result.ok) return setError(result.error.message)
    if (id === latest.current.id) {
      latest.current = EMPTY
      writeKept(EMPTY)
      setKept(EMPTY)
      setView(null)
    }
    void loadOpen()
    field.current?.focus()
  }

  const enter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  if (added) {
    const total = added.reduce((n, note) => n + note.cards.length, 0)
    return (
      <div ref={step} tabIndex={-1} data-quiet-focus>
        <p role="status" className="type-reading">
          Added {cards(total)} to My words.
        </p>
        <ul className="mt-3 border-t border-border">
          {added.map((note) => (
            <li key={note.id} className="border-b border-border">
              <NoteLink note={note} lang={note.track} className="flex min-h-target items-center type-reading underline underline-offset-4">
                {note.lemma}
              </NoteLink>
            </li>
          ))}
        </ul>
        <Button
          variant="primary"
          className="mt-4"
          onClick={() => {
            setAdded(null)
            requestAnimationFrame(() => field.current?.focus())
          }}
        >
          Capture something else
        </Button>
      </div>
    )
  }

  const others = open.filter((c) => c.id !== kept.id)
  return (
    <>
      <form onSubmit={submit}>
        <TextArea
          ref={field}
          data-first-focus
          label="Word, sentence, concept or link"
          help="Enter looks it up. Shift and Enter starts a new line."
          value={kept.text}
          maxLength={CAPTURE_LIMIT}
          onChange={(e) => {
            keep({ text: e.target.value, kind: null })
            setError('')
          }}
          onKeyDown={enter}
        />

        <p role="alert" className="mt-2 type-body text-terracotta">
          {error}
        </p>
        <p role="status" className="type-data text-ink-muted">
          {busy === 'recognise' && 'Recognising and looking for duplicates.'}
          {busy === 'enrich' && (current?.kind === 'link' ? 'Fetching the page and asking for cards. This can take a minute.' : 'Asking the model for cards. This can take a minute.')}
          {busy === 'accept' && 'Saving the cards.'}
        </p>

        {!current && (
          <Button type="submit" variant="primary" className="mt-2" aria-disabled={busy !== null || !text}>
            Look it up
          </Button>
        )}

        {current && (
          <div ref={step} tabIndex={-1} data-quiet-focus className="mt-2">
            <label className="flex flex-wrap items-center gap-3 type-ui">
              Recognised as
              <select
                className="min-h-target rounded-sm border border-control bg-elevated px-3 py-2 type-body"
                value={current.kind}
                onChange={(e) => lookUp(e.target.value as CaptureKind)}
              >
                {Object.entries(KINDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {current.link?.title && <p className="mt-2 type-body text-ink-muted">{current.link.title}</p>}

            {current.duplicates.length > 0 && (
              <section aria-label="Already among your words" className="mt-4">
                <h3 className="type-heading">You may have this already</h3>
                <ul className="mt-2 border-t border-border-strong">
                  {current.duplicates.map((note) => (
                    <li key={note.id} className="border-b border-border">
                      <NoteLink note={note} className="flex min-h-target flex-wrap items-baseline gap-x-4 py-2">
                        <span className="type-data text-ink-muted">{MATCHES[note.match]}</span>
                        <HitLine note={note} />
                      </NoteLink>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {current.message && <p className="mt-4 type-body">{current.message}</p>}

            {manual && (
              <div className="mt-4">
                <ManualFields manual={manual} onChange={(next) => keep({ manual: next })} />
              </div>
            )}
            {edits && (
              <ul aria-label="Suggested cards" className="mt-4 flex flex-col gap-8">
                {edits.map((edit, i) => (
                  <Suggested key={i} edit={edit} onChange={(next) => keep({ edits: edits.map((e, at) => (at === i ? next : e)) })} />
                ))}
              </ul>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-4">
              {manual || edits ? (
                <Button type="submit" variant="primary" aria-disabled={busy !== null || count === 0}>
                  Add {cards(count)}
                </Button>
              ) : (
                <>
                  <Button type="submit" variant="primary" aria-disabled={busy !== null}>
                    {current.status === 'failed' ? 'Send it again' : 'Suggest cards'}
                  </Button>
                  <Button variant="secondary" onClick={byHand}>
                    Fill in by hand
                  </Button>
                </>
              )}
              <Button onClick={() => void discard(current.id)}>Discard</Button>
            </div>
          </div>
        )}
      </form>

      {others.length > 0 && !current && (
        <section aria-label="Open captures" className="mt-8">
          <h3 className="type-heading">Left open</h3>
          <ul className="mt-2 border-t border-border-strong">
            {others.map((capture) => (
              <li key={capture.id} className="flex flex-wrap items-center justify-between gap-x-4 border-b border-border py-2">
                <span className="min-w-0 flex-1 truncate type-body">{capture.text}</span>
                <span className="flex gap-2">
                  <Button
                    onClick={() => {
                      keep({ ...EMPTY, text: capture.text, id: capture.id })
                      show(capture)
                      setMoved((n) => n + 1)
                    }}
                  >
                    Take up<span className="sr-only">: {capture.text.slice(0, 60)}</span>
                  </Button>
                  <Button onClick={() => void discard(capture.id)}>
                    Discard<span className="sr-only">: {capture.text.slice(0, 60)}</span>
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
