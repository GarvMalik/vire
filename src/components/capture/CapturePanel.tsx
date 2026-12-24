import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { CAPTURE_LIMIT, type CaptureKind, type CaptureView } from '~/lib/shared/capture'
import type { NoteView } from '~/lib/shared/library'
import type { Result } from '~/lib/shared/result'
import { call, REMOTE_TIMEOUT_MS } from '../call'
import { captureApi } from '../capture-client'
import { plural } from '../memory/figures'
import { Button } from '../ui/Button'
import { Select, TextArea } from '../ui/Field'
import { HitLine, NoteLink } from '../words/NoteList'
import { buildManual, buildNotes, carried, editsFrom, EMPTY, manualCount, manualFrom, readKept, ticked, writeKept, type Kept } from './draft'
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
const characters = (n: number) => plural(n, 'character')

type Busy = 'recognise' | 'inbox' | 'enrich' | 'accept' | null

/** Capture as in DESIGN.md 4.5, in the panel over a page and on its own page. */
export function CapturePanel({ initialText, initialSource }: { initialText?: string | undefined; initialSource?: string | undefined } = {}) {
  const [kept, setKept] = useState<Kept>(EMPTY)
  const [view, setView] = useState<CaptureView | null>(null)
  const [open, setOpen] = useState<CaptureView[]>([])
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState('')
  const [inboxNotice, setInboxNotice] = useState('')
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

  /** The open capture that is to replace what stands in the field, until the user has said so. */
  const [asking, setAsking] = useState<string | null>(null)
  const question = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (asking) question.current?.focus()
  }, [asking])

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
    const stored = readKept()
    if (initialText && initialText.trim() !== '') {
      latest.current = { ...EMPTY, text: initialText }
      setKept(latest.current)
    } else {
      latest.current = stored
      setKept(latest.current)
    }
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
  }, [initialText])

  /** Goes up when a capture is discarded: what was still being asked about it no longer matters, whether it works or not. */
  const round = useRef(0)
  async function run<T>(what: Busy, request: () => Promise<Result<T>>, done: (data: T) => void) {
    if (busy) return
    setBusy(what)
    setError('')
    const mine = round.current
    const result = await call(request, { timeoutMs: REMOTE_TIMEOUT_MS })
    // Cards that were saved are always reported.
    if (!alive.current || (what !== 'accept' && mine !== round.current)) return
    setBusy(null)
    if (!result.ok) return setError(`${result.error.message} Your text is kept.`)
    done(result.data)
    setMoved((n) => n + 1)
  }

  const text = kept.text.trim()
  const tooLong = text.length > CAPTURE_LIMIT
  const stale = view !== null && text !== view.text
  const current = view !== null && !stale ? view : null

  const lookUp = (kind: CaptureKind | null) => {
    if (!text) return setError('Type or paste something first.')
    if (tooLong) return
    setInboxNotice('')
    keep({ kind })
    void run(
      'recognise',
      () => captureApi.recognise({ data: { text, kind, id: latest.current.id, source: initialSource ?? null } }),
      (next) => {
        // The form was filled in for what was looked up before. Another text needs a new one, and another kind a changed one.
        const { manual: filled } = latest.current
        keep({ edits: null, manual: filled && view && next.text === view.text ? carried(filled, view, next) : null })
        show(next)
      },
    )
  }

  /** 2-second inbox save (Cmd/Ctrl+Enter, R8.4.3): saves pending capture offline with Voikko metadata and clears the field. */
  const saveToInbox = () => {
    if (!text) return setError('Type or paste something first.')
    if (tooLong) return
    setInboxNotice('')
    void run(
      'inbox',
      () => captureApi.recognise({ data: { text, kind: kept.kind, id: null, inbox: true, source: initialSource ?? null } }),
      (saved) => {
        keep(EMPTY)
        setView(null)
        setInboxNotice(`Saved “${saved.text.length > 48 ? `${saved.text.slice(0, 48)}…` : saved.text}” to inbox.`)
        void loadOpen()
        requestAnimationFrame(() => field.current?.focus())
      },
    )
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
    const sent = latest.current.text
    const save = async () => {
      const result = await captureApi.accept({ data: { id, notes: built.notes, collectionId: null } })
      // Closed meanwhile: what was saved is not offered again when the panel is next opened.
      const stored = readKept()
      if (result.ok && !alive.current && stored.id === id && stored.text === sent) writeKept(EMPTY)
      return result
    }
    void run('accept', save, (notes) => {
      // Something else typed while the cards were being saved is not theirs to clear.
      keep({ ...EMPTY, text: latest.current.text === sent ? '' : latest.current.text })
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

  const takeUp = (capture: CaptureView) => {
    setAsking(null)
    keep({ ...EMPTY, text: capture.text, id: capture.id })
    show(capture)
    setMoved((n) => n + 1)
  }

  const discard = async (id: string) => {
    // Cards of it are being saved, and that cannot be called off.
    if (busy === 'accept' && id === latest.current.id) return
    // Emptied before the server answers, so that whatever is typed meanwhile is new and stays.
    const before = id === latest.current.id ? { kept: latest.current, view } : null
    if (before) {
      round.current++
      setBusy(null)
      setError('')
      setView(null)
      keep(EMPTY)
      field.current?.focus()
    }
    const result = await call(() => captureApi.discard({ data: { id } }))
    if (!alive.current) return
    if (!result.ok) {
      setError(result.error.message)
      if (before && latest.current.text === '') {
        keep(before.kept)
        setView(before.view)
      }
    }
    void loadOpen()
    if (!before) field.current?.focus()
  }

  const enter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault()
      if (!current) saveToInbox()
      return
    }
    if (event.shiftKey) return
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
          help="Enter looks it up. Cmd or Ctrl and Enter saves to inbox. Shift and Enter starts a new line."
          value={kept.text}
          onChange={(e) => {
            keep({ text: e.target.value, kind: null })
            setError('')
            setInboxNotice('')
          }}
          onKeyDown={enter}
        />

        <p role="alert" className="mt-2 type-body text-terracotta">
          {error || (tooLong && `This is ${characters(text.length)}. At most ${characters(CAPTURE_LIMIT)} can be looked up at once, so shorten it.`)}
        </p>
        <p role="status" className="type-data text-ink-muted">
          {busy === 'recognise' && 'Recognising and looking for duplicates.'}
          {busy === 'inbox' && 'Saving to inbox.'}
          {busy === 'enrich' && (current?.kind === 'link' ? 'Fetching the page and asking for cards. This can take a minute.' : 'Asking the model for cards. This can take a minute.')}
          {busy === 'accept' && 'Saving the cards.'}
          {!busy && inboxNotice}
        </p>

        {!current && (
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" aria-disabled={busy !== null || !text || tooLong}>
              Look it up
            </Button>
            <Button type="button" variant="secondary" aria-disabled={busy !== null || !text || tooLong} onClick={saveToInbox}>
              Save to inbox
            </Button>
          </div>
        )}

        {current && (
          <div ref={step} tabIndex={-1} data-quiet-focus className="mt-2">
            <label className="flex flex-wrap items-center gap-3 type-ui">
              Recognised as
              <Select
                className=""
                value={current.kind}
                onChange={(e) => lookUp(e.target.value as CaptureKind)}
              >
                {Object.entries(KINDS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </label>
            {current.link?.title && <p className="mt-2 type-body text-ink-muted">{current.link.title}</p>}
            {current.analysis && (current.analysis.lemma || current.analysis.pos || current.analysis.form) && (
              <p className="mt-2 type-data text-ink-muted">
                Finnish analyser:{' '}
                {current.analysis.lemma && (
                  <span lang="fi" className="text-ink">
                    {current.analysis.lemma}
                  </span>
                )}
                {[current.analysis.pos, current.analysis.form].filter(Boolean).length > 0 &&
                  `${current.analysis.lemma ? ' · ' : ''}${[current.analysis.pos, current.analysis.form].filter(Boolean).join(' · ')}`}
                {current.analysis.compound.length > 1 && ` (${current.analysis.compound.join(' + ')})`}
              </p>
            )}
            {current.source && <p className="mt-1 type-data text-ink-muted">Source: {current.source}</p>}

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
              <Button onClick={() => void discard(current.id)} aria-disabled={busy === 'accept'}>
                Discard
              </Button>
            </div>
          </div>
        )}
      </form>

      {others.length > 0 && !current && (
        <section aria-label="Open captures" className="mt-8">
          <h3 className="type-heading">Inbox ({others.length})</h3>
          <ul className="mt-2 border-t border-border-strong">
            {others.map((capture) =>
              asking === capture.id ? (
                <li key={capture.id} className="border-b border-border py-3">
                  <p ref={question} tabIndex={-1} data-quiet-focus className="type-body wrap-anywhere">
                    What you typed above has not been looked up. It would be replaced by “{capture.text.length > 60 ? `${capture.text.slice(0, 60)}…` : capture.text}”.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => takeUp(capture)}>
                      Replace what I typed
                    </Button>
                    <Button
                      onClick={() => {
                        setAsking(null)
                        field.current?.focus()
                      }}
                    >
                      Keep it
                    </Button>
                  </div>
                </li>
              ) : (
                <li key={capture.id} className="flex flex-col items-start gap-3 border-b border-border py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                  <span className="line-clamp-2 max-w-full min-w-0 type-body wrap-anywhere">{capture.text}</span>
                  <span className="flex shrink-0 gap-2">
                    <Button onClick={() => (text ? setAsking(capture.id) : takeUp(capture))}>
                      Take up<span className="sr-only">: {capture.text.slice(0, 60)}</span>
                    </Button>
                    <Button onClick={() => void discard(capture.id)}>
                      Discard<span className="sr-only">: {capture.text.slice(0, 60)}</span>
                    </Button>
                  </span>
                </li>
              ),
            )}
          </ul>
        </section>
      )}
    </>
  )
}
