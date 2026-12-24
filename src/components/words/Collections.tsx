/** The learner's own chapters and decks (REQ-012): make, rename, fill, and put into a contrast set. */
import { useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Cefr, type Track } from '~/lib/shared/card'
import type { ChapterView, CollectionSummary, ConfusionSetView, NoteHit, NoteView, PackView } from '~/lib/shared/library'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Failed } from '../ui/Failed'
import { Select, TextArea, TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { HitLine } from './NoteList'

type Fields = { title: string; cefr: string; text: string }

function CollectionForm({ fields, submit, onSubmit, onClose }: { fields: Fields; submit: string; onSubmit: (fields: Fields) => Promise<string>; onClose: () => void }) {
  const [value, setValue] = useState(fields)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!value.title.trim()) return setError('Give it a name.')
    setBusy(true)
    const message = await onSubmit(value)
    setBusy(false)
    setError(message)
  }
  return (
    <form onSubmit={(e) => void send(e)} noValidate className="flex flex-col gap-4">
      <TextField data-first-focus label="Name" value={value.title} maxLength={200} onChange={(e) => setValue({ ...value, title: e.target.value })} />
      <label className="block type-ui">
        <span className="mb-1 block">Level</span>
        <Select value={value.cefr} onChange={(e) => setValue({ ...value, cefr: e.target.value })}>
          <option value="">Not set</option>
          {Cefr.options.map((level) => (
            <option key={level}>{level}</option>
          ))}
        </Select>
      </label>
      <TextArea label="What it is about" help="Optional." rows={4} value={value.text} maxLength={1200} onChange={(e) => setValue({ ...value, text: e.target.value })} />
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-3">
        <Button type="submit" variant="primary" aria-disabled={busy}>
          {submit}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}

const payload = (fields: Fields) => ({ title: fields.title.trim(), cefr: fields.cefr ? Cefr.parse(fields.cefr) : null, text: fields.text.trim() || null })

/** A new chapter opens on its own page. A new deck is handed to `onMade`. */
export function MakeCollection({ kind, track, onMade }: { kind: 'chapter' | 'deck'; track: Track; onMade?: (made: CollectionSummary) => void }) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const label = kind === 'chapter' ? 'Make a chapter' : 'Make a deck'
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
        {label}
      </Button>
      {open && (
        <Dialog title={label} onClose={() => setOpen(false)}>
          <CollectionForm
            fields={{ title: '', cefr: '', text: '' }}
            submit={label}
            onClose={() => setOpen(false)}
            onSubmit={async (fields) => {
              const result = await call(() => libraryApi.createCollection({ data: { kind, track, ...payload(fields) } }))
              if (!result.ok) return `${result.error.message} Nothing was made.`
              setOpen(false)
              if (kind === 'chapter') void navigate({ to: '/finnish/$id', params: { id: result.data.id } })
              else onMade?.(result.data)
              return ''
            }}
          />
        </Dialog>
      )}
    </>
  )
}

const noun = (view: Pick<ChapterView, 'kind'>) => (view.kind === 'chapter' ? 'chapter' : 'deck')

/** The controls on a chapter or deck of the learner's own. */
export function OwnControls({ view, onChanged }: { view: PackView; onChanged: () => void }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState<'change' | 'items' | 'sets' | 'delete' | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const close = () => {
    setDeleteError('')
    setOpen(null)
  }
  const remove = async () => {
    if (deleting) return
    setDeleting(true)
    setDeleteError('')
    const result = await call(() => libraryApi.deleteCollection({ data: { id: view.id } }))
    setDeleting(false)
    if (!result.ok) return setDeleteError(result.error.message)
    close()
    if (view.kind === 'chapter') void navigate({ to: '/finnish' })
    else {
      onChanged()
      void navigate({ to: view.track === 'fi' ? '/words' : '/decks' })
    }
  }
  return (
    <div className="mb-4 flex flex-wrap gap-x-4 gap-y-3">
      <Button variant="secondary" onClick={() => setOpen('items')}>
        Add or take out items
      </Button>
      <Button variant="secondary" onClick={() => setOpen('change')}>
        Rename or describe
      </Button>
      <Button variant="secondary" onClick={() => setOpen('sets')}>
        Contrast sets
      </Button>
      <Button onClick={() => setOpen('delete')}>Delete {noun(view)}</Button>
      {open === 'change' && (
        <Dialog title={`Change the ${noun(view)}`} onClose={close}>
          <CollectionForm
            fields={{ title: view.title, cefr: view.cefr ?? '', text: view.body?.idea ?? view.intro ?? '' }}
            submit="Save changes"
            onClose={close}
            onSubmit={async (fields) => {
              const result = await call(() => libraryApi.updateCollection({ data: { id: view.id, ...payload(fields) } }))
              if (!result.ok) return `${result.error.message} Nothing was changed.`
              close()
              onChanged()
              return ''
            }}
          />
        </Dialog>
      )}
      {open === 'items' && (
        <Dialog title={`Items in ${view.title}`} onClose={close}>
          <Items id={view.id} onChanged={onChanged} />
        </Dialog>
      )}
      {open === 'sets' && (
        <Dialog title="Contrast sets" onClose={close}>
          <Sets collection={view} />
        </Dialog>
      )}
      {open === 'delete' && (
        <Dialog title={`Delete ${noun(view)}`} onClose={() => !deleting && close()}>
          <p className="type-body">
            Delete “{view.title}”? Items that belong only to this {noun(view)} will also be deleted. Your review history is kept.
          </p>
          {deleteError && (
            <p role="alert" className="mt-2 type-body text-terracotta">
              {deleteError}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-4">
            <Button variant="secondary" data-first-focus aria-disabled={deleting} onClick={() => !deleting && close()}>
              Cancel
            </Button>
            <Button variant="secondary" aria-disabled={deleting} onClick={() => void remove()}>
              Confirm delete
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

/** What is in it is read only when it is asked for: a deck can be long. */
function Items({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { state, retry } = useLoad(id, () => libraryApi.getChapter({ data: { id } }))
  if (state.status === 'error') return <Failed message={state.message} onRetry={retry} />
  return state.status === 'ready' ? <ItemPicker view={state.data} onChanged={onChanged} /> : <Skeleton />
}

function ItemPicker({ view, onChanged }: { view: ChapterView; onChanged: () => void }) {
  const [typed, setTyped] = useState('')
  const [query, setQuery] = useState('')
  const [members, setMembers] = useState(() => new Set(view.notes.map((n) => n.id)))
  const [said, setSaid] = useState({ error: '', done: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 150)
    return () => clearTimeout(timer)
  }, [typed])
  const list = useLoad(query, () => libraryApi.listNotes({ data: { track: view.track, collectionId: null, query, offset: 0 } }))

  const toggle = async (note: NoteHit) => {
    if (busy) return
    setBusy(true)
    const member = !members.has(note.id)
    const result = await call(() => libraryApi.setMembership({ data: { noteId: note.id, collectionId: view.id, member } }))
    setBusy(false)
    if (!result.ok) return setSaid({ error: result.error.message, done: '' })
    setMembers((before) => {
      const next = new Set(before)
      if (member) next.add(note.id)
      else next.delete(note.id)
      return next
    })
    setSaid({ error: '', done: member ? `Added ${note.lemma}.` : `Took out ${note.lemma}.` })
    onChanged()
  }

  return (
    <>
      <TextField data-first-focus label="Search" type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} onClear={() => setTyped('')} />
      <p role="status" className="mt-2 type-data text-ink-muted">
        {said.done}
      </p>
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>
      {list.state.status === 'loading' && <Skeleton />}
      {list.state.status === 'error' && <Failed message={list.state.message} onRetry={list.retry} />}
      {list.state.status === 'ready' && (
        <>
          {list.state.data.total === 0 && <p className="type-body text-ink-muted">{query ? `Nothing matches “${query}”.` : 'There are no items in this language yet.'}</p>}
          {list.state.data.total > list.state.data.hits.length && (
            <p className="mb-2 type-data text-ink-muted">The first {list.state.data.hits.length} items are shown. Search to find others.</p>
          )}
          <ul>
            {list.state.data.hits.map((note) => (
              <li key={note.id} className="flex flex-col items-start gap-3 border-t border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-4">
                  <HitLine note={note} />
                </span>
                <Button variant="secondary" className="shrink-0" onClick={() => void toggle(note)}>
                  {members.has(note.id) ? 'Take out' : 'Add'}
                  <span className="sr-only">
                    {' '}
                    <span lang={note.track}>{note.lemma}</span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

type Draft = { id: string | null; title: string; members: string[] }

/** The sets this chapter or deck is in, and a form to make or change one of the learner's own. */
function Sets({ collection }: { collection: PackView }) {
  const sets = useLoad('sets', () => libraryApi.listConfusionSets())
  const all = useLoad('collections', () => libraryApi.listCollections(), true)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [done, setDone] = useState('')

  if (sets.state.status === 'error') return <Failed message={sets.state.message} onRetry={sets.retry} />
  if (all.state.status === 'error') return <Failed message={all.state.message} onRetry={all.retry} />
  if (sets.state.status !== 'ready' || all.state.status !== 'ready') return <Skeleton />

  const mine = sets.state.data.filter((s) => s.members.some((m) => m.id === collection.id))
  const choices = all.state.data.filter((c) => c.track === collection.track)

  if (draft) {
    return (
      <SetForm
        draft={draft}
        choices={choices}
        onClose={() => setDraft(null)}
        onSaved={(saved) => {
          sets.set(saved)
          setDraft(null)
          setDone('Set saved.')
        }}
      />
    )
  }
  return (
    <>
      <p className="type-body">A contrast drill mixes the cards of the chapters and decks in a set, so that you have to tell them apart.</p>
      {mine.length === 0 && <p className="mt-3 type-body text-ink-muted">{collection.title} is in no set yet.</p>}
      <ul className="mt-3">
        {mine.map((set) => (
          <li key={set.id} className="flex flex-col items-start gap-3 border-t border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="min-w-0">
              <span className="block type-reading wrap-anywhere">{set.title}</span>
              <span className="block type-data text-ink-muted">{set.members.map((m) => m.title).join(', ')}</span>
            </span>
            {set.origin === 'user' && (
              <Button variant="secondary" className="shrink-0" onClick={() => setDraft({ id: set.id, title: set.title, members: set.members.map((m) => m.id) })}>
                Change<span className="sr-only">: {set.title}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p role="status" className="mt-2 type-data text-ink-muted">
        {done}
      </p>
      <Button variant="secondary" className="mt-2" data-first-focus onClick={() => setDraft({ id: null, title: '', members: [collection.id] })}>
        Make a set
      </Button>
    </>
  )
}

function SetForm({ draft, choices, onClose, onSaved }: { draft: Draft; choices: CollectionSummary[]; onClose: () => void; onSaved: (sets: ConfusionSetView[]) => void }) {
  const [title, setTitle] = useState(draft.title)
  const [members, setMembers] = useState(draft.members)
  const [picked, setPicked] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const name = (id: string) => choices.find((c) => c.id === id)?.title ?? 'Unknown'

  // The dialog has already placed its focus, so this form places its own.
  useEffect(() => {
    document.getElementById('set-form')?.querySelector('input')?.focus()
  }, [])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!title.trim()) return setError('Give the set a name.')
    if (members.length < 2) return setError('A set needs at least two chapters or decks.')
    setBusy(true)
    const result = await call(() => libraryApi.saveConfusionSet({ data: { id: draft.id, title: title.trim(), members } }))
    setBusy(false)
    if (!result.ok) return setError(`${result.error.message} The set was not saved.`)
    onSaved(result.data)
  }

  return (
    <form id="set-form" onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-4">
      <TextField label="Name of the set" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      <ul aria-label="In this set">
        {members.map((id) => (
          <li key={id} className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="min-w-0 type-reading wrap-anywhere">{name(id)}</span>
            <Button className="shrink-0" onClick={() => setMembers(members.filter((m) => m !== id))}>
              Remove<span className="sr-only">: {name(id)}</span>
            </Button>
          </li>
        ))}
      </ul>
      {members.length < 6 && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <label className="block min-w-0 flex-1 type-ui">
            <span className="mb-1 block">Another chapter or deck</span>
            <Select value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Choose one</option>
              {choices
                .filter((c) => !members.includes(c.id))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
            </Select>
          </label>
          <Button
            variant="secondary"
            onClick={() => {
              if (!picked) return
              setMembers([...members, picked])
              setPicked('')
            }}
          >
            Add to the set
          </Button>
        </div>
      )}
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-3">
        <Button type="submit" variant="primary" aria-disabled={busy}>
          Save set
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </form>
  )
}

/** On an item's page: the chapters and decks it is in, adding and taking out. */
export function Membership({ note, onChange }: { note: NoteView; onChange: (note: NoteView) => void }) {
  const all = useLoad('collections', () => libraryApi.listCollections(), true)
  const [picked, setPicked] = useState('')
  const [said, setSaid] = useState({ error: '', done: '' })
  const [busy, setBusy] = useState(false)
  const collections = all.state.status === 'ready' ? all.state.data : []
  const isOwn = (id: string) => collections.find((c) => c.id === id)?.key === null
  // A supplied item cannot be moved among the supplied chapters.
  const supplied = note.origin === 'supplied'
  const choices = collections.filter((c) => c.track === note.track && !note.collections.some((m) => m.id === c.id) && (!supplied || c.key === null))

  const set = async (collectionId: string, member: boolean) => {
    if (busy) return
    setBusy(true)
    const result = await call(() => libraryApi.setMembership({ data: { noteId: note.id, collectionId, member } }))
    setBusy(false)
    if (!result.ok) return setSaid({ error: result.error.message, done: '' })
    onChange(result.data)
    setPicked('')
    setSaid({ error: '', done: member ? 'Added.' : 'Taken out.' })
    document.getElementById('membership')?.focus()
  }

  return (
    <>
      <ul id="membership" tabIndex={-1} data-quiet-focus aria-label="Chapters and decks with this item">
        {note.collections.map((c) => (
          <li key={c.id} className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="min-w-0 type-body wrap-anywhere">{c.title}</span>
            {note.collections.length > 1 && (!supplied || isOwn(c.id)) && (
              <Button className="shrink-0" onClick={() => void set(c.id, false)}>
                Take out<span className="sr-only"> of {c.title}</span>
              </Button>
            )}
          </li>
        ))}
      </ul>
      {all.state.status === 'error' && <Failed message={all.state.message} onRetry={all.retry} />}
      {choices.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
          <label className="block min-w-0 flex-1 type-ui">
            <span className="mb-1 block">{supplied ? 'Add to a chapter or deck of your own' : 'Add to a chapter or deck'}</span>
            <Select value={picked} onChange={(e) => setPicked(e.target.value)}>
              <option value="">Choose one</option>
              {choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </label>
          <Button variant="secondary" onClick={() => picked && void set(picked, true)}>
            Add
          </Button>
        </div>
      ) : (
        all.state.status === 'ready' && supplied && <p className="mt-2 type-data text-ink-muted">To put this item elsewhere, make a chapter or deck of your own.</p>
      )}
      <p role="status" className="mt-2 type-data text-ink-muted">
        {said.done}
      </p>
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>
    </>
  )
}
