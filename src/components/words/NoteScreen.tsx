import { Link } from '@tanstack/react-router'
import { useRef, useState, type ReactNode } from 'react'
import { resolveNotePronunciation } from '~/lib/finnish/pronunciation'
import { STUDY_MODES, type Register, type Track, type Turn } from '~/lib/shared/card'
import type { NoteCard, NoteDetail } from '~/lib/shared/content'
import type { NoteView } from '~/lib/shared/library'
import { Accent, PlayButtons, PlayerProvider } from '../audio/Play'
import { studyDayOf } from '~/lib/shared/day'
import { BringBack } from '../BringBack'
import { studyApi } from '../study-client'
import { whenAt } from '../review/format'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Registers } from '../Registers'
import { EditDialog } from '../review/EditDialog'
import { Forms, Gloss } from '../review/Forms'
import { useSettings } from '../shell/settings'
import { Page } from '../shell/Page'
import { Button } from '../ui/Button'
import { Dialogue } from '../ui/Dialogue'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { Picture } from '../ui/Picture'
import { Pronunciation } from '../ui/Pronunciation'
import { useLoad, useTitle } from '../useLoad'
import { Membership } from './Collections'
import { Doubt } from './Doubt'
import { REGION_NAMES, RUDENESS_NAMES, TIER_NAMES } from './filters'
import { CURRENCY_NAMES, editedWords, MODE_LABELS, monthOf, statusWords } from './format'
import { AddCardDialog, EditNoteDialog } from './NoteDialogs'

export function NoteScreen({ id, under }: { id: string; under: '/words' | '/decks' }) {
  const { state, retry, reload, set } = useLoad(id, () => libraryApi.getNote({ data: { id } }))
  const [deleted, setDeleted] = useState<{ id: string; lemma: string } | null>(null)
  const [undoError, setUndoError] = useState('')
  const note = state.status === 'ready' ? state.data : null
  useTitle(note?.lemma ?? null)

  async function undoDelete() {
    if (!deleted) return
    setUndoError('')
    const result = await call(() => libraryApi.restoreNote({ data: { id: deleted.id } }))
    if (!result.ok) return setUndoError(result.error.message)
    setDeleted(null)
    set(result.data)
  }

  return (
    <PlayerProvider>
      {/* The word itself is the page's heading. */}
      <Page title={deleted ? 'Item deleted' : note ? <span lang={note.track}>{note.lemma}</span> : 'Item'} under={under}>
        {deleted ? (
          <div className="max-w-measure">
            <p role="status" className="type-body">
              Deleted <span lang={note?.track}>{deleted.lemma}</span>. Review history is kept.
            </p>
            {undoError && (
              <p role="alert" className="mt-2 type-body text-terracotta">
                {undoError}
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-4">
              <Button variant="secondary" onClick={() => void undoDelete()}>
                Undo delete
              </Button>
              <Link to={under} className="inline-flex min-h-target items-center type-ui underline underline-offset-4">
                Back to list
              </Link>
            </div>
          </div>
        ) : (
          <>
            {state.status === 'loading' && <Skeleton />}
            {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
            {note && (
              <Accent value={note.detail.region ?? note.update?.detail.region}>
                <Note note={note} onChange={set} onEdited={reload} onDeleted={() => setDeleted({ id: note.id, lemma: note.lemma })} />
              </Accent>
            )}
          </>
        )}
      </Page>
    </PlayerProvider>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="border-b border-border-strong pb-2 type-heading">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  )
}

/** What is read about an item, apart from its cards. Also used to set two versions side by side. */
function Detail({ detail, lang, lemma, play }: { detail: NoteDetail; lang: Track; lemma: string; play: boolean }) {
  const { regionalNotes } = useSettings()
  const facts = [
    ['Strength', detail.strength],
    // The register line of the first packs says both in words.
    ['Register', detail.register ?? (([detail.region && REGION_NAMES[detail.region], detail.rudeness && RUDENESS_NAMES[detail.rudeness]].filter(Boolean).join('; ') || null))],
    ['Tone', detail.emotionalTone],
    ['Where it stops fitting', detail.registerBoundary],
    ['Neutral', detail.neutralEquivalent],
    ['Word for word', detail.literalMeaning],
    ['Where it comes from', detail.origin],
    ['How common', detail.tier && TIER_NAMES[detail.tier]],
    ['In use', detail.currency && `${CURRENCY_NAMES[detail.currency]}${detail.checkedAt ? ` (checked ${monthOf(detail.checkedAt)})` : ''}`],
  ] as const
  return (
    <>
      {detail.spoken && (
        <div className="mt-3">
          <Registers
            example={{ standard: lemma, spoken: detail.spoken, regional: null, gloss: null }}
            lang={lang}
            {...(play ? { tools: (text: string, register: string) => <PlayButtons text={text} lang={lang} name={`the ${register} word`} /> } : {})}
          />
        </div>
      )}
      {detail.nuance && (
        <p className="mt-3 max-w-measure type-body">
          <Forms text={detail.nuance} lang={lang} />
        </p>
      )}
      {detail.dialogue && <Conversation turns={detail.dialogue} />}
      {facts.some(([, value]) => Boolean(value)) && (
        <dl className="mt-4 grid max-w-measure grid-cols-answer items-baseline gap-x-6 gap-y-2 border-t border-border pt-3">
          {facts.map(
            ([label, value]) =>
              value && (
                <div key={label} className="contents">
                  <dt className="type-data text-ink-muted">{label}</dt>
                  <dd className="type-body">
                    <Forms text={value} lang={lang} />
                  </dd>
                </div>
              ),
          )}
        </dl>
      )}
      {detail.forms.length > 0 && (
        <dl className="mt-4 grid grid-cols-answer items-baseline gap-x-6">
          {detail.forms.map((f) => (
            <div key={f.label} className="contents">
              <dt className="type-data text-ink-muted">{f.label}</dt>
              <dd lang={lang} className="type-reading">
                {f.form}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {detail.collocations.length > 0 && (
        <>
          <p className="mt-4 type-data text-ink-muted">Goes with</p>
          <ul>
            {detail.collocations.map((c) => (
              <li key={c} lang={lang} className="type-reading">
                {c}
              </li>
            ))}
          </ul>
        </>
      )}
      {detail.near.length > 0 && (
        <>
          <p className="mt-4 type-data text-ink-muted">Close to, but not the same</p>
          <dl>
            {detail.near.map((n) => (
              <div key={n.text} className="mt-2">
                <dt lang={lang} className="type-reading">
                  {n.text}
                </dt>
                <dd className="max-w-measure type-body text-ink-muted">
                  <Forms text={n.difference} lang={lang} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {detail.examples.map((example) => (
        <div key={example.standard} className="mt-4 border-t border-border pt-3">
          <Registers
            example={example}
            lang={lang}
            {...(play ? { tools: (text: string, _register: string, name: string) => <PlayButtons text={text} lang={lang} name={name} /> } : {})}
          />
          {example.gloss && (
            <p className="mt-1 type-body text-ink-muted">
              <Gloss text={example.gloss} lang={lang} />
            </p>
          )}
          {regionalNotes && example.regional && (
            <p className="mt-2 type-body text-ink-muted">
              Heard around Tampere, for listening: <span lang="fi">{example.regional}</span>
            </p>
          )}
        </div>
      ))}
    </>
  )
}

/** All of it, as people speak, with a button for the written form. */
function Conversation({ turns }: { turns: readonly Turn[] }) {
  const [register, setRegister] = useState<Register>('spoken')
  return (
    <div className="mt-4">
      <Dialogue turns={turns} register={register} label="The conversation" />
      <Button className="mt-3" onClick={() => setRegister(register === 'spoken' ? 'standard' : 'spoken')}>
        {register === 'spoken' ? 'Show standard Finnish' : 'Show spoken Finnish'}
      </Button>
    </div>
  )
}

function CardText({ card, lang }: { card: NoteCard; lang: Track }) {
  return (
    <>
      <p className="type-data text-ink-muted">
        {card.prompt.turns ? 'Conversation' : MODE_LABELS[card.mode]}
        {!STUDY_MODES.includes(card.mode) && ' · Used later'}
      </p>
      <p className="type-body text-ink-muted">{card.prompt.instruction}</p>
      <p lang={card.prompt.lang} className="type-reading">
        <Forms text={card.prompt.text} lang={lang} />
        {card.prompt.cue && <span className="text-ink-muted"> ({card.prompt.cue})</span>}
      </p>
      {card.prompt.picture && <p className="type-body text-ink-muted">Picture: {card.prompt.picture.alt}</p>}
      <p className="type-body">
        <span className="text-ink-muted">Answer: </span>
        <span lang={card.answer.lang}>{card.answer.display}</span>
      </p>
    </>
  )
}

function Note({ note, onChange, onEdited, onDeleted }: { note: NoteView; onChange: (note: NoteView) => void; onEdited: () => void; onDeleted: () => void }) {
  const [editing, setEditing] = useState<NoteView['cards'][number] | null>(null)
  const [editingNote, setEditingNote] = useState(false)
  const [addingCard, setAddingCard] = useState(false)
  const [confirmDeleteNote, setConfirmDeleteNote] = useState(false)
  const [deletedCardId, setDeletedCardId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [saved, setSaved] = useState('')
  const cards = useRef<HTMLUListElement>(null)
  const concept = note.kind === 'concept'
  const hasDialogue = Boolean(note.detail.dialogue && note.detail.dialogue.length > 0)
  const pronStandard = resolveNotePronunciation({
    track: note.track,
    kind: note.kind,
    lemma: note.lemma,
    spoken: note.detail.spoken,
    pronunciation: note.detail.pronunciation ?? null,
    hasDialogue,
    register: 'standard',
  })
  const pronSpoken =
    note.track === 'fi' && note.detail.spoken && note.detail.spoken !== note.lemma
      ? resolveNotePronunciation({
          track: note.track,
          kind: note.kind,
          lemma: note.lemma,
          spoken: note.detail.spoken,
          pronunciation: note.detail.pronunciation ?? null,
          hasDialogue,
          register: 'spoken',
        })
      : null

  const [now] = useState(() => Date.now())
  const today = studyDayOf(now)
  const firstCollectionId = note.collections[0]?.id ?? null
  const hasActiveCards = note.cards.some((c) => !c.suspended && !c.withdrawn)

  async function burySingleCard(cardId: string, index: number) {
    setActionError('')
    const result = await call(() => studyApi.buryCard({ data: { cardId, days: 1, siblings: false } }))
    if (!result.ok) return setActionError(result.error.message)
    setNotice(`Card ${index + 1} buried until ${result.data.buriedUntilDay}.`)
    onEdited()
  }

  async function removeNote() {
    setActionError('')
    const result = await call(() => libraryApi.deleteNote({ data: { id: note.id } }))
    if (!result.ok) return setActionError(result.error.message)
    onDeleted()
  }

  async function removeCard(cardId: string, index: number) {
    setActionError('')
    const result = await call(() => libraryApi.deleteCard({ data: { id: cardId } }))
    if (!result.ok) return setActionError(result.error.message)
    setDeletedCardId(cardId)
    setNotice(`Card ${index + 1} deleted. Review history is kept.`)
    onChange(result.data)
  }

  async function undoCardDelete() {
    if (!deletedCardId) return
    setActionError('')
    const result = await call(() => libraryApi.restoreCard({ data: { id: deletedCardId } }))
    if (!result.ok) return setActionError(result.error.message)
    setDeletedCardId(null)
    setNotice('Card restored.')
    onChange(result.data)
  }

  return (
    <>
      <div className="flex items-start justify-between gap-4 sm:gap-6">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap gap-x-4 type-data text-ink-muted">
            {note.pos && <span>{note.pos}</span>}
            {note.cefr && <span>Level {note.cefr}, an estimate</span>}
          </p>
          <Pronunciation guide={pronStandard} lang={note.track} className="mt-2" />
          {pronSpoken && pronSpoken.respelling !== pronStandard?.respelling && (
            <div className="mt-1 flex flex-wrap items-baseline gap-2">
              <span className="type-data text-ink-subtle">Spoken:</span>
              <Pronunciation guide={pronSpoken} lang={note.track} />
            </div>
          )}
          {note.gloss && <p className="mt-2 type-reading">{concept ? note.gloss : <Gloss text={note.gloss} lang={note.track} />}</p>}
          {/* With a spoken form, the pair below has a button for each register. */}
          {!concept && !note.detail.spoken && (
            <div data-say-scope className="mt-2">
              <PlayButtons text={note.lemma} lang={note.track} name="the word" />
            </div>
          )}
          <p className="mt-3 max-w-measure type-body">{statusWords(note)}</p>
          {note.authorDoubt && <p className="mt-1 max-w-measure type-body">The author was not sure: <Forms text={note.authorDoubt} lang={note.track} /></p>}
          {note.doubtNote && <p className="mt-1 max-w-measure type-body">Your reason for doubting it: {note.doubtNote}</p>}
        </div>
        {note.detail.picture && <Picture name={note.detail.picture} />}
      </div>
      {note.update && <Update note={note} onChange={onChange} />}

      {/* With a newer version waiting, "Yours" above already shows this. */}
      {!note.update && <Detail detail={note.detail} lang={note.track} lemma={note.lemma} play />}

      {/* What the item says comes first, and what can be done with it after (R7.1.6, R8.3.5). */}
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        {firstCollectionId && hasActiveCards && (
          <Link
            to="/review"
            search={{ collection: firstCollectionId, mode: 'cram', preset: 'all', note: note.id }}
            className="inline-flex min-h-target items-center type-ui text-fjord underline underline-offset-4"
          >
            Practise this item
          </Link>
        )}
        <Doubt noteId={note.id} note={note} onSaved={onChange} />
        <Button variant="secondary" onClick={() => setEditingNote(true)}>
          Edit item
        </Button>
        {!confirmDeleteNote ? (
          <Button onClick={() => setConfirmDeleteNote(true)}>Delete item</Button>
        ) : (
          <span className="inline-flex flex-wrap items-center gap-3">
            <span className="type-data text-ink-muted">Delete this item and its cards?</span>
            <Button variant="secondary" onClick={() => void removeNote()}>
              Confirm delete
            </Button>
            <Button onClick={() => setConfirmDeleteNote(false)}>Cancel</Button>
          </span>
        )}
      </div>
      <p role="status" className="mt-2 max-w-measure type-body empty:hidden">
        {saved}
      </p>
      {actionError && (
        <p role="alert" className="mt-2 type-body text-terracotta">
          {actionError}
        </p>
      )}

      <Section title="Cards">
        <div className="mb-3 flex flex-wrap items-center gap-4">
          <Button variant="secondary" onClick={() => setAddingCard(true)}>
            Add card
          </Button>
          {notice && (
            <p role="status" className="type-data text-ink-muted">
              {notice}
            </p>
          )}
          {deletedCardId && <Button onClick={() => void undoCardDelete()}>Undo card delete</Button>}
        </div>
        {note.cards.length === 0 && <p className="type-body text-ink-muted">No cards.</p>}
        <ul ref={cards}>
          {note.cards.map((card, i) => (
            <li key={card.id} tabIndex={-1} data-quiet-focus data-card={card.id} className="border-b border-border py-3">
              <CardText card={card} lang={note.track} />
              {!card.withdrawn && !card.suspended && (
                <p className="mt-1 type-data text-ink-muted">
                  {cardScheduleText(card, now, today)}
                </p>
              )}
              {card.withdrawn && <p className="type-data text-ink-muted">No longer part of the course: not reviewed.</p>}
              {card.suspended && !card.withdrawn && (
                <div className="my-2">
                  <p className="mb-2 type-data text-ink-muted">Suspended: not reviewed until you bring it back.</p>
                  <BringBack
                    cardId={card.id}
                    name={`card ${i + 1}`}
                    onDone={() => {
                      setNotice(`Card ${i + 1} is back in your reviews.`)
                      // The button goes away, and focus must not go with it.
                      cards.current?.querySelector<HTMLElement>(`[data-card="${card.id}"]`)?.focus()
                      onEdited()
                    }}
                  />
                </div>
              )}
              <div className="flex flex-wrap gap-4">
                <Button className="-ml-2" onClick={() => setEditing(card)}>
                  Edit<span className="sr-only"> card {i + 1}</span>
                </Button>
                {!card.withdrawn && !card.suspended && (!card.buriedUntilDay || card.buriedUntilDay <= today) && (
                  <Button onClick={() => void burySingleCard(card.id, i)}>
                    Bury until tomorrow<span className="sr-only"> card {i + 1}</span>
                  </Button>
                )}
                <Button onClick={() => void removeCard(card.id, i)}>
                  Delete<span className="sr-only"> card {i + 1}</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Part of">
        <Membership note={note} onChange={onChange} />
      </Section>

      <Section title="Where it is from">
        <dl className="grid grid-cols-answer items-baseline gap-x-6 gap-y-1">
          <dt className="type-data text-ink-muted">Source</dt>
          <dd className="type-body">{note.source}</dd>
          <dt className="type-data text-ink-muted">Licence</dt>
          <dd className="type-body">{note.licence}</dd>
          {note.edited && (
            <>
              <dt className="type-data text-ink-muted">Changes</dt>
              <dd className="type-body">You have edited it.</dd>
            </>
          )}
        </dl>
      </Section>

      {editing && <EditDialog card={editing} onClose={() => setEditing(null)} onSaved={onEdited} />}
      {editingNote && (
        <EditNoteDialog
          note={note}
          onClose={() => setEditingNote(false)}
          onSaved={(next) => {
            setSaved(editedWords(note, next))
            onChange(next)
          }}
        />
      )}
      {addingCard && <AddCardDialog note={note} onClose={() => setAddingCard(false)} onSaved={onChange} />}
    </>
  )
}

/** Plain-English memory strength (S90) and next review line for one card (R8.3.5). */
function cardScheduleText(card: NoteView['cards'][number], now: number, today: string): string {
  const snooze = card.buriedUntilDay && card.buriedUntilDay > today ? ` · Buried until ${card.buriedUntilDay}` : ''
  if (card.state === 0) return `New card${snooze}`
  if (card.state === 1 || card.state === 3) return `In learning · next ready ${whenAt(card.dueAt, now)}${snooze}`
  const days = Math.max(1, Math.round(card.s90Days))
  const recall = days === 1 ? '90% recall for about 1 day' : `90% recall for about ${days} days`
  const due = card.dueAt <= now ? 'due now' : `next ready ${whenAt(card.dueAt, now)}`
  return `${recall} · ${due}${snooze}`
}

/** An item both edited and updated: the two versions, and the choice (REQ-012). */
function Update({ note, onChange }: { note: NoteView; onChange: (note: NoteView) => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { update } = note
  if (!update) return null
  const choose = async (keep: 'mine' | 'supplied') => {
    if (busy) return
    setBusy(true)
    const result = await call(() => libraryApi.chooseVersion({ data: { id: note.id, keep } }))
    setBusy(false)
    if (!result.ok) return setError(result.error.message)
    onChange(result.data)
    document.getElementById('content')?.focus()
  }
  const versions = [
    { title: 'Yours', lemma: note.lemma, gloss: note.gloss, detail: note.detail, cards: note.cards as NoteCard[] },
    { title: 'New version', ...update },
  ]
  return (
    <Section title="There is a newer version">
      <p className="max-w-measure type-body">You edited this item, and it has since been updated. Your review history is kept either way.</p>
      <div className="mt-4 grid gap-6 sm:grid-cols-2">
        {versions.map((v) => (
          <section key={v.title} aria-label={v.title} className="border-t-2 border-border-strong pt-2">
            <h3 className="type-ui">{v.title}</h3>
            <p lang={note.track} className="type-reading">
              {v.lemma}
            </p>
            {v.gloss && <p className="type-body">{v.gloss}</p>}
            <Detail detail={v.detail} lang={note.track} lemma={v.lemma} play={false} />
            {v.cards.map((card, i) => (
              <div key={i} className="mt-3 border-t border-border pt-2">
                <CardText card={card} lang={note.track} />
              </div>
            ))}
          </section>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-3">
        <Button variant="secondary" aria-disabled={busy} onClick={() => void choose('mine')}>
          Keep mine
        </Button>
        <Button variant="secondary" aria-disabled={busy} onClick={() => void choose('supplied')}>
          Use the new one
        </Button>
      </div>
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>
    </Section>
  )
}
