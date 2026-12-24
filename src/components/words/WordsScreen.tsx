import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { Track } from '~/lib/shared/card'
import { NO_FILTERS, PAGE_SIZE, type CollectionSummary, type Filters } from '~/lib/shared/library'
import { call } from '../call'
import { settledWords } from '../finnish/toc'
import { libraryApi } from '../library-client'
import { Forms } from '../review/Forms'
import { BackIcon } from '../shell/Back'
import { Page } from '../shell/Page'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { MakeCollection, OwnControls } from './Collections'
import { FilterBar } from './FilterBar'
import { isFiltered } from './filters'
import { packGroups } from './groups'
import { pageRange } from './format'
import { NoteList } from './NoteList'

type Where = { query: string; offset: number; pack: string | null; filters: Filters }
const EVERYTHING: Where = { query: '', offset: 0, pack: null, filters: NO_FILTERS }
/** Where each list was left, so that going back from an item returns there. In memory only. */
const left: Record<string, Where> = {}
let arriving = false
/** Makes the next visit to Words or Decks open at one pack. */
export function leaveAt(track: Track, pack: string) {
  arriving = true
  left[track === 'fi' ? 'Words' : 'Decks'] = { ...EVERYTHING, pack }
}

/** The packs stand above the list, so whatever changes the list also goes to it. */
function toList() {
  const heading = document.getElementById('list')
  heading?.focus({ preventScroll: true })
  // With the way back to the packs, which stands above the heading.
  heading?.closest('section')?.scrollIntoView()
}

/** Words is for Finnish. Decks holds everything else. Each lists its packs above its items. */
export function WordsScreen({ title, track, open = null }: { title: 'Words' | 'Decks'; track: Track; /** The pack in the address, for a window that starts here. */ open?: string | null }) {
  const [arrived] = useState(() => open !== null && left[title] === undefined)
  const [where, setWhere] = useState<Where>(() => left[title] ?? { ...EVERYTHING, pack: open })
  const [now] = useState(() => Date.now())
  // The pack is read from the address once. After that the list is what the user makes of it, and a reload starts afresh.
  const navigate = useNavigate()
  useEffect(() => {
    if (open !== null) void navigate({ to: title === 'Words' ? '/words' : '/decks', search: {}, replace: true, resetScroll: false })
  }, [open, title, navigate])
  const [typed, setTyped] = useState(where.query)
  useEffect(() => {
    left[title] = where
  }, [title, where])
  // A search waits for a pause in the typing.
  useEffect(() => {
    const query = typed.trim()
    const timer = setTimeout(() => setWhere((w) => (w.query === query ? w : { ...w, query, offset: 0 })), 150)
    return () => clearTimeout(timer)
  }, [typed])

  const collections = useLoad('collections', async () => {
      const result = await libraryApi.listCollections()
      // A pack that is not there, from an old address, gives way to the whole list.
      if (result.ok) setWhere((w) => (w.pack !== null && w.pack === open && !result.data.some((c) => c.id === w.pack) ? EVERYTHING : w))
      return result
    },
    true,
  )
  const list = useLoad(`${title} ${where.pack} ${Object.values(where.filters).join(' ')} ${where.offset} ${where.query}`, async () => {
      const result = await libraryApi.listNotes({ data: { track, collectionId: where.pack, query: where.query, offset: where.offset, ...where.filters } })
      // Study, or a filter set meanwhile, may leave fewer pages than there were: the last one takes the place of one that is gone.
      if (result.ok && result.data.hits.length === 0 && result.data.total > 0) {
        const offset = Math.floor((result.data.total - 1) / PAGE_SIZE) * PAGE_SIZE
        setWhere((w) => (w === where ? { ...w, offset } : w))
      }
      // `asked` keeps the words about the list true to the list on screen while the next one is read.
      return result.ok ? { ok: true as const, data: { ...result.data, asked: where } } : result
    },
    true,
  )
  const packs = collections.state.status === 'ready' ? collections.state.data.filter((c) => c.kind === 'deck' && c.track === track) : []
  const pack = packs.find((p) => p.id === where.pack)
  const ready = pack !== undefined && list.state.status === 'ready'
  useEffect(() => {
    if (!ready || !(arriving || arrived)) return
    arriving = false
    // After the shell has put focus on the new page, and the router has scrolled it to its top.
    const frame = requestAnimationFrame(toList)
    return () => cancelAnimationFrame(frame)
  }, [ready, arrived])
  const show = (id: string | null) => {
    setTyped('')
    setWhere({ ...EVERYTHING, pack: id })
    toList()
  }
  /** Closes the pack and goes to its row, where it was opened. */
  const backToPacks = (id: string) => {
    setTyped('')
    setWhere(EVERYTHING)
    document.getElementById(`pack-${id}`)?.focus()
  }
  const page = (offset: number) => {
    setWhere((w) => ({ ...w, offset }))
    toList()
  }

  return (
    <Page
      title={title}
      aside={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:gap-x-6">
          <Button onClick={() => document.querySelector<HTMLElement>('#content input[type=search]')?.focus()}>Search</Button>
          <Link to="/words/doubtful" className="inline-flex min-h-target items-center type-ui underline underline-offset-4">
            Doubtful items
          </Link>
          <MakeCollection
            kind="deck"
            track={track}
            onMade={(made) => {
              collections.reload()
              show(made.id)
            }}
          />
        </span>
      }
    >
      {packs.length > 0 && (
        <section aria-labelledby="packs" className="mb-12">
          <h2 id="packs" className="border-b border-border-strong pb-2 type-heading">
            Packs
          </h2>
          {packGroups(packs).map((group) => (
            <div key={group.title ?? ''}>
              {group.title && <h3 className="mt-6 type-ui text-ink-muted">{group.title}</h3>}
              <ul>
                {group.packs.map((p) => (
                  <Pack key={p.id} pack={p} shown={p.id === where.pack} onShow={() => show(p.id === where.pack ? null : p.id)} onChanged={collections.reload} />
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      <section aria-labelledby="list">
        {pack && (
          <Button onClick={() => backToPacks(pack.id)} className="mb-2">
            <BackIcon />
            Back to packs
          </Button>
        )}
        <h2 id="list" tabIndex={-1} data-quiet-focus className="mb-3 type-heading">
          {pack ? pack.title : title === 'Decks' ? 'All items' : 'All words'}
        </h2>
        {pack && <Deck key={pack.id} id={pack.id} track={pack.track} onChanged={() => (collections.reload(), list.reload())} />}
        <TextField label="Search" type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} onClear={() => setTyped('')} className="mb-4" />
        <FilterBar
          value={where.filters}
          onChange={(filters) => setWhere((w) => ({ ...w, filters, offset: 0 }))}
          english={track === 'en' && pack?.key !== null}
          words={{ fresh: 'Not seen yet', usual: where.query ? 'Best match' : pack ? 'Pack order' : 'A to Z' }}
        >
          <p role="status" className="type-data text-ink-muted">
            {list.state.status === 'ready' && (
              <>
                {list.state.data.total > 0
                  ? pageRange(list.state.data.asked.offset, list.state.data.hits.length, list.state.data.total)
                  : list.state.data.asked.query
                    ? `Nothing matches “${list.state.data.asked.query}”${isFiltered(list.state.data.asked.filters) ? ' with these filters' : ''}.`
                    : isFiltered(list.state.data.asked.filters)
                      ? 'Nothing fits these filters.'
                      : 'Nothing here yet. Capture adds your own words.'}
                {list.state.data.folded && '. Nothing matched exactly, so ä and a, and ö and o, were treated alike.'}
              </>
            )}
          </p>
        </FilterBar>

        {list.state.status === 'loading' && <Skeleton />}
        {list.state.status === 'error' && (
          <div className="mt-6">
            <Failed message={list.state.message} onRetry={list.retry} />
          </div>
        )}
        {list.state.status === 'ready' && (
          <>
            {list.state.data.hits.length > 0 && <NoteList notes={list.state.data.hits} label={pack?.title ?? title} now={list.state.data.asked.filters.order === 'seen' ? now : undefined} />}
            {list.state.data.total > PAGE_SIZE && (
              <nav aria-label="Pages" className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
                <Button variant="secondary" className="aria-disabled:text-ink-subtle" aria-disabled={where.offset === 0} onClick={() => where.offset > 0 && page(Math.max(0, where.offset - PAGE_SIZE))}>
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  className="aria-disabled:text-ink-subtle"
                  aria-disabled={where.offset + PAGE_SIZE >= list.state.data.total}
                  onClick={() => list.state.status === 'ready' && where.offset + PAGE_SIZE < list.state.data.total && page(where.offset + PAGE_SIZE)}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )}
      </section>
    </Page>
  )
}

/** What the shown pack is for, and the controls on a deck of the learner's own. */
function Deck({ id, track, onChanged }: { id: string; track: Track; onChanged: () => void }) {
  const { state, reload } = useLoad(id, () => libraryApi.getPack({ data: { id } }))
  if (state.status !== 'ready') return null
  return (
    <>
      {state.data.intro && (
        <p className="mb-3 max-w-measure type-body">
          <Forms text={state.data.intro} lang={track} />
        </p>
      )}
      {state.data.key === null && (
        <OwnControls
          view={state.data}
          onChanged={() => {
            reload()
            onChanged()
          }}
        />
      )}
    </>
  )
}

function Pack({ pack, shown, onShow, onChanged }: { pack: CollectionSummary; shown: boolean; onShow: () => void; onChanged: () => void }) {
  const [error, setError] = useState('')
  const toggle = async () => {
    const result = await call(() => libraryApi.startCollection({ data: { id: pack.id, started: !pack.started } }))
    if (!result.ok) return setError(result.error.message)
    setError('')
    onChanged()
  }
  return (
    <li className="border-b border-border py-2">
      <div className="flex flex-wrap items-center gap-x-4">
        <span className="max-w-full flex-1 wrap-break-word">
          <span className="block type-reading">{pack.title}</span>
          <span className="flex flex-wrap gap-x-4 type-data text-ink-muted">
            {pack.started && <span className="text-ink">started</span>}
            <span>{settledWords(pack)}</span>
            {pack.cefr && <span>{pack.cefr}</span>}
          </span>
        </span>
        <span className="ml-auto flex max-w-full flex-col items-end sm:flex-row sm:gap-3">
          <Button id={`pack-${pack.id}`} onClick={onShow}>
            {shown ? 'Hide words' : 'Show words'}<span className="sr-only">: {pack.title}</span>
          </Button>
          <Button variant="secondary" onClick={() => void toggle()}>
            {pack.started ? 'Stop new cards' : 'Start pack'}
            <span className="sr-only">: {pack.title}</span>
          </Button>
        </span>
      </div>
      <p role="alert" className="type-data text-terracotta">
        {error}
      </p>
    </li>
  )
}
