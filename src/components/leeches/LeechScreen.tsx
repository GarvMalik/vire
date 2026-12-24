import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { NoteCard } from '~/lib/shared/content'
import type { LeechView, Reformulation } from '~/lib/shared/remediation'
import { call, REMOTE_TIMEOUT_MS } from '../call'
import { useShortcuts } from '../keys/KeyboardProvider'
import { restDigits } from '../keys/rest'
import { libraryApi } from '../library-client'
import { Forms, Gloss } from '../review/Forms'
import { Page } from '../shell/Page'
import { studyApi } from '../study-client'
import { BUTTON, Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { TextArea, TextField } from '../ui/Field'
import { Kbd } from '../ui/Kbd'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { CardFields } from './CardFields'
import { buildCue, buildExample, buildSplit, fieldsOf, simplerFrom, type Built } from './forms'
import { leechApi } from './leech-client'

type Kind = Reformulation['kind']
const CHOICES: { kind: Kind; label: string; what: string }[] = [
  { kind: 'split', label: 'Split into simpler cards', what: 'This card is put away and the new ones take its place.' },
  { kind: 'cue', label: 'Add a contrasting cue', what: 'The same card with a hint that tells it apart. Its schedule is kept.' },
  { kind: 'example', label: 'Attach a personal example', what: 'A sentence of your own, shown with the answer.' },
  { kind: 'suspend', label: 'Suspend', what: 'The card is not asked again until you bring it back, from Memory or from its item.' },
]

/** One card that keeps slipping at a time (REQ-008). All four changes work by hand. */
export function LeechScreen() {
  const { state, retry } = useLoad('leeches', () => leechApi.listLeeches())
  const semi = useLoad('semi-leeches', () => leechApi.getSemiLeechCount())
  const semiCount = semi.state.status === 'ready' ? semi.state.data.count : 0
  /** Cards dealt with or passed over in this visit. */
  const [gone, setGone] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const left = state.status === 'ready' ? state.data.filter((l) => !gone.includes(l.cardId)) : []
  const leech = left[0]

  const next = (words: string) => {
    if (!leech) return
    setGone((list) => [...list, leech.cardId])
    setNotice(words)
  }

  return (
    <Page
      title="Cards that keep slipping"
      under="/memory"
      aside={
        <div className="flex flex-col items-end gap-1">
          {leech && <p className="type-data text-ink-muted">{left.length} to look at</p>}
          {semiCount > 0 && (
            <p className="type-data text-ink-muted">
              {semiCount} other {semiCount === 1 ? 'card has' : 'cards have'} 4+ misses
            </p>
          )}
        </div>
      }
    >
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && !leech && (
        <>
          <p className="type-reading">{state.data.length === 0 ? 'No card is slipping at the moment.' : 'That was the last one.'}</p>
          {state.data.length === 0 && <p className="mt-2 max-w-measure type-body text-ink-muted">A card comes here after it has been missed several times and still does not stay.</p>}
          <Link to="/" className={`${BUTTON.secondary} mt-6`}>
            Back to Today
          </Link>
        </>
      )}
      <p role="status" className="type-data text-ink-muted">
        {notice}
      </p>
      {leech && (
        <Leech
          key={leech.cardId}
          leech={leech}
          first={gone.length === 0}
          onDone={next}
          onStale={(words) => {
            setNotice(words)
            retry()
          }}
        />
      )}
    </Page>
  )
}

function Leech({ leech, first, onDone, onStale }: { leech: LeechView; first: boolean; onDone: (notice: string) => void; onStale: (notice: string) => void }) {
  const [kind, setKind] = useState<Kind | null>(null)
  const [cueOpen, setCueOpen] = useState(false)
  const [cueText, setCueText] = useState(leech.nuance ?? '')
  const [cueBusy, setCueBusy] = useState(false)
  const [cueMessage, setCueMessage] = useState('')
  const [buryBusy, setBuryBusy] = useState(false)
  const head = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const last = useRef<Kind | null>(null)
  const { prompt, answer } = leech.card
  const days = Math.max(1, Math.round(leech.s90))

  async function savePersonalCue(event: FormEvent) {
    event.preventDefault()
    if (cueBusy) return
    setCueBusy(true)
    setCueMessage('')
    const loaded = await call(() => libraryApi.getNote({ data: { id: leech.noteId } }))
    if (!loaded.ok) {
      setCueBusy(false)
      setCueMessage(loaded.error.message)
      return
    }
    const note = loaded.data
    const saved = await call(() =>
      libraryApi.editNote({
        data: {
          id: note.id,
          lemma: note.lemma,
          pos: note.pos,
          cefr: note.cefr,
          gloss: note.gloss,
          nuance: cueText.trim() || null,
          spoken: note.detail.spoken,
          pronunciation: note.detail.pronunciation ?? null,
          examples: note.detail.examples,
        },
      }),
    )
    setCueBusy(false)
    if (!saved.ok) {
      setCueMessage(saved.error.message)
      return
    }
    setCueOpen(false)
    const updatedCount = saved.data.cards.filter((c) => {
      const prev = note.cards.find((p) => p.id === c.id)
      return prev && prev.version !== c.version
    }).length
    const follow =
      updatedCount > 0 ? ` Updated ${updatedCount} ${updatedCount === 1 ? 'card' : 'cards'} to follow.` : ''
    setCueMessage(`Personal cue saved.${follow}`)
  }

  async function coolOff7Days() {
    if (buryBusy) return
    setBuryBusy(true)
    const result = await call(() => studyApi.buryCard({ data: { cardId: leech.cardId, days: 7, siblings: true } }))
    setBuryBusy(false)
    if (!result.ok) {
      setCueMessage(result.error.message)
      return
    }
    onDone(`Buried for 7 days (until ${result.data.buriedUntilDay}). Schedule unchanged.`)
  }

  // The next card takes focus. The first one leaves it where the page put it.
  useEffect(() => {
    if (!first) head.current?.focus()
  }, [first])
  // Closing a form returns focus to the choice it came from.
  useEffect(() => {
    if (kind === null && last.current) list.current?.querySelector<HTMLElement>(`[data-kind="${last.current}"]`)?.focus()
    last.current = kind
  }, [kind])

  useShortcuts((command) => {
    if (command.type === 'close' && kind) setKind(null)
    else if (command.type === 'grade' && !kind) {
      const choice = CHOICES[command.grade - 1]
      if (choice) restDigits()
      setKind(choice?.kind ?? null)
    }
    else return false
    return true
  })

  return (
    <>
      <div ref={head} tabIndex={-1} data-quiet-focus>
        <h2 lang={leech.track} className="type-headword">
          {leech.lemma}
        </h2>
        <p className="mt-1 type-data text-ink-muted">
          {[leech.collection, `missed ${leech.misses} times`, days === 1 ? '1 day to 90% recall' : `${days} days to 90% recall`].filter(Boolean).join(' · ')}
        </p>
      </div>
      <dl className="mt-4 border-y border-border-strong py-4">
        <dt className="type-data text-ink-subtle">It asks</dt>
        <dd className="type-body">{prompt.instruction}</dd>
        <dd lang={prompt.lang} className="type-reading">
          <Forms text={prompt.text} lang={leech.track} />
          {prompt.cue && <> ({prompt.cue})</>}
        </dd>
        {prompt.picture && <dd className="type-body text-ink-muted">Picture: {prompt.picture.alt}</dd>}
        {prompt.gloss && (
          <dd className="type-body text-ink-muted">
            <Gloss text={prompt.gloss} lang={leech.track} />
          </dd>
        )}
        <dt className="mt-3 type-data text-ink-subtle">The answer</dt>
        <dd lang={answer.lang} className="type-reading">
          {answer.display}
        </dd>
        <dt className="mt-3 type-data text-ink-subtle">What went wrong lately</dt>
        {leech.wrongAnswers.length === 0 ? (
          <dd className="type-body">Nothing was written for these misses.</dd>
        ) : (
          [...new Set(leech.wrongAnswers)].map((text) => {
            const times = leech.wrongAnswers.filter((t) => t === text).length
            return (
              <dd key={text} className="flex items-baseline gap-3 type-reading">
                <span lang={answer.lang}>{text}</span>
                {times > 1 && <span className="type-data text-ink-muted">{times} times</span>}
              </dd>
            )
          })
        )}
      </dl>

      {kind === null ? (
        <>
          <div className="mt-4 border-b border-border pb-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Button variant="secondary" onClick={() => setCueOpen((v) => !v)}>
                {cueOpen ? 'Hide personal cue' : 'Edit personal cue'}
              </Button>
              {leech.contrastSetId ? (
                <Link to="/review" search={{ drill: leech.contrastSetId }} className={BUTTON.secondary}>
                  Practise contrast{leech.contrastTitle ? `: ${leech.contrastTitle}` : ''}
                </Link>
              ) : leech.collectionId ? (
                <Link to="/review" search={{ collection: leech.collectionId, mode: 'cram', preset: 'shakiest' }} className={BUTTON.secondary}>
                  Practise weak cards
                </Link>
              ) : null}
              <Button variant="secondary" aria-disabled={buryBusy} onClick={() => void coolOff7Days()}>
                Cool off for 7 days
              </Button>
            </div>
            {cueMessage && (
              <p role="status" className="mt-2 type-data text-ink-muted">
                {cueMessage}
              </p>
            )}
            {cueOpen && (
              <form onSubmit={(e) => void savePersonalCue(e)} className="mt-3 max-w-measure">
                <TextArea
                  label="Personal cue or mnemonic"
                  help="Saved on the item note; related cards update automatically."
                  value={cueText}
                  onChange={(e) => setCueText(e.target.value)}
                />
                <div className="mt-2 flex gap-3">
                  <Button type="submit" variant="primary" aria-disabled={cueBusy}>
                    Save cue
                  </Button>
                  <Button type="button" onClick={() => setCueOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
          <ul ref={list} aria-label="What to do with it" className="mt-6 flex flex-col gap-3">
            {CHOICES.map((choice, i) => (
              <li key={choice.kind}>
                <button
                  type="button"
                  data-kind={choice.kind}
                  aria-keyshortcuts={String(i + 1)}
                  onClick={() => setKind(choice.kind)}
                  className={`${BUTTON.secondary} w-full justify-start! py-2 text-left`}
                >
                  <Kbd single>{String(i + 1)}</Kbd>
                  <span>
                    <span className="block">{choice.label}</span>
                    <span className="block type-body text-ink-muted">{choice.what}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Button className="mt-4" onClick={() => onDone('Left as it is.')}>
            Leave it for now
          </Button>
        </>
      ) : (
        <Change leech={leech} kind={kind} onBack={() => setKind(null)} onDone={onDone} onStale={onStale} />
      )}
    </>
  )
}

type Draft = {
  split: { base: NoteCard; fields: ReturnType<typeof fieldsOf> }[]
  cue: ReturnType<typeof fieldsOf>
  example: { standard: string; spoken: string; gloss: string }
}

const splitFrom = (cards: NoteCard[]) => cards.map((card) => ({ base: card, fields: fieldsOf(card) }))

/** A suggestion put into the forms, to be edited before it is saved. */
function filled(draft: Draft, change: Reformulation): Draft {
  if (change.kind === 'split') return { ...draft, split: splitFrom(change.cards) }
  if (change.kind === 'cue') return { ...draft, cue: fieldsOf({ mode: draft.cue.mode, prompt: change.prompt, answer: change.answer }) }
  if (change.kind === 'example') return { ...draft, example: { standard: change.example.standard, spoken: change.example.spoken ?? '', gloss: change.example.gloss ?? '' } }
  return draft
}

function Change({ leech, kind, onBack, onDone, onStale }: { leech: LeechView; kind: Kind; onBack: () => void; onDone: (notice: string) => void; onStale: (notice: string) => void }) {
  const [draft, setDraft] = useState<Draft>(() => ({
    split: splitFrom([simplerFrom(leech.card), simplerFrom(leech.card)]),
    cue: fieldsOf(leech.card),
    example: { standard: '', spoken: '', gloss: '' },
  }))
  /** What the form held before a suggestion replaced it. */
  const [before, setBefore] = useState<Draft | null>(null)
  const [busy, setBusy] = useState<'saving' | 'asking' | null>(null)
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const choice = CHOICES.find((c) => c.kind === kind)

  useEffect(() => {
    form.current?.querySelector<HTMLElement>('input, textarea, select, [data-first-focus]')?.focus()
  }, [])

  function build(): Built {
    if (kind === 'split') return buildSplit(draft.split)
    if (kind === 'cue') return buildCue(leech.card, draft.cue)
    if (kind === 'example') return buildExample(leech.track, draft.example)
    return { ok: true, change: { kind: 'suspend' } }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const built = build()
    if (!built.ok) return setError(built.message)
    setBusy('saving')
    setError('')
    const result = await call(() => leechApi.reformulate({ data: { cardId: leech.cardId, version: leech.version, change: built.change } }))
    setBusy(null)
    if (result.ok) return onDone(kind === 'suspend' ? 'Card suspended.' : 'Saved.')
    if (result.error.code === 'stale_card' || result.error.code === 'not_found') return onStale(result.error.message)
    setError(`${result.error.message} Your text is still here.`)
  }

  async function suggest() {
    if (busy || kind === 'suspend') return
    setBusy('asking')
    setError('')
    const result = await call(() => leechApi.suggestReformulation({ data: { cardId: leech.cardId, kind } }), { timeoutMs: REMOTE_TIMEOUT_MS })
    setBusy(null)
    if (!result.ok) return setError(result.error.message)
    setBefore(draft)
    setDraft(filled(draft, result.data))
  }

  const answerLang = leech.card.answer.lang
  const example = (name: keyof Draft['example']) => (event: { target: { value: string } }) => setDraft({ ...draft, example: { ...draft.example, [name]: event.target.value } })

  return (
    // The wizard's one movement: a form coming in (DESIGN.md 6).
    <form ref={form} onSubmit={(e) => void save(e)} aria-labelledby="change-title" className="mt-6 flex flex-col gap-4 transition-transform duration-180 ease-drawer starting:translate-y-4">
      <h3 id="change-title" className="type-heading">
        {choice?.label}
      </h3>
      <p className="max-w-measure type-body text-ink-muted">{choice?.what}</p>

      {kind === 'split' && (
        <>
          {draft.split.map((card, i) => (
            <fieldset key={i} className="border-t border-border-strong pt-4">
              <legend className="pr-3 type-ui">New card {i + 1}</legend>
              <CardFields
                modes
                fields={card.fields}
                lang={card.base.answer.lang}
                promptLang={card.base.prompt.lang}
                onChange={(fields) => setDraft({ ...draft, split: draft.split.map((c, at) => (at === i ? { ...c, fields } : c)) })}
              />
              {draft.split.length > 2 && (
                <Button className="mt-2" onClick={() => setDraft({ ...draft, split: draft.split.filter((_, at) => at !== i) })}>
                  Remove card {i + 1}
                </Button>
              )}
            </fieldset>
          ))}
          {draft.split.length < 4 && (
            <Button className="self-start" onClick={() => setDraft({ ...draft, split: [...draft.split, ...splitFrom([simplerFrom(leech.card)])] })}>
              Add a card
            </Button>
          )}
        </>
      )}
      {kind === 'cue' && <CardFields fields={draft.cue} lang={answerLang} promptLang={leech.card.prompt.lang} onChange={(cue) => setDraft({ ...draft, cue })} />}
      {kind === 'example' && (
        <>
          <TextArea label={leech.track === 'fi' ? 'Sentence in standard Finnish' : 'Sentence'} lang={leech.track} value={draft.example.standard} onChange={example('standard')} />
          {leech.track === 'fi' && <TextField label="Sentence as spoken" help="Leave empty if speech does not differ." lang="fi" value={draft.example.spoken} onChange={example('spoken')} />}
          <TextField label="Meaning in English" lang="en" value={draft.example.gloss} onChange={example('gloss')} />
        </>
      )}

      <p role="alert" className="max-w-measure type-body">
        {error}
      </p>
      <p aria-live="polite" className="type-data text-ink-muted">
        {busy === 'asking' ? 'Asking for a suggestion.' : before ? 'A draft from the model. Check it before saving.' : ''}
      </p>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Button type="submit" variant="primary" aria-disabled={busy !== null} data-first-focus={kind === 'suspend' ? '' : undefined}>
          {kind === 'suspend' ? 'Suspend card' : kind === 'split' ? `Save ${draft.split.length} cards` : 'Save change'}
        </Button>
        {kind !== 'suspend' && (
          <Button variant="secondary" onClick={() => void suggest()} aria-disabled={busy !== null}>
            Suggest
          </Button>
        )}
        {before && (
          <Button
            onClick={() => {
              setDraft(before)
              setBefore(null)
            }}
          >
            Put my text back
          </Button>
        )}
        <Button onClick={onBack} aria-keyshortcuts="Escape">
          Back <Kbd>Esc</Kbd>
        </Button>
      </div>
    </form>
  )
}
