import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import type { Track } from '~/lib/shared/card'
import { PAGE_SIZE, type CollectionSummary } from '~/lib/shared/library'
import { call } from '../call'
import { settledWords } from '../finnish/toc'
import { libraryApi } from '../library-client'
import { Forms } from '../review/Forms'
import { Page } from '../shell/Page'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { pageRange } from './format'
import { NoteList } from './NoteList'

type Where = { query: string; offset: number; pack: string | null }
/** Where each list was left, so that going back from an item returns there. In memory only. */
const left: Record<string, Where> = {}

/** The packs stand above the list, so whatever changes the list also goes to it. */
function toList() {
  const heading = document.getElementById('list')
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView()
}

/** Words shows everything; English shows the English track. Both list their packs. */
export function WordsScreen({ title, track }: { title: 'Words' | 'English'; track: Track | null }) {
  const [where, setWhere] = useState<Where>(() => left[title] ?? { query: '', offset: 0, pack: null })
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

  const collections = useLoad('collections', () => libraryApi.listCollections(), true)
  const list = useLoad(`${title} ${where.pack} ${where.offset} ${where.query}`, async () => {
      const result = await libraryApi.listNotes({ data: { track, collectionId: where.pack, query: where.query, offset: where.offset } })
      // `asked` keeps the words about the list true to the list on screen while the next one is read.
      return result.ok ? { ok: true as const, data: { ...result.data, asked: where } } : result
    },
    true,
  )
  const packs = collections.state.status === 'ready' ? collections.state.data.filter((c) => c.kind === 'deck' && c.track === (track ?? 'fi')) : []
  const pack = packs.find((p) => p.id === where.pack)
  const show = (id: string | null) => {
    setTyped('')
    setWhere({ query: '', offset: 0, pack: id })
    toList()
  }
  const page = (offset: number) => {
    setWhere((w) => ({ ...w, offset }))
    toList()
  }

  return (
    <Page
      title={title}
      aside={
        <span className="flex flex-wrap gap-x-6">
          <Button onClick={() => document.querySelector<HTMLElement>('#content input[type=search]')?.focus()}>Search</Button>
          {title === 'Words' && (
            <Link to="/words/doubtful" className="inline-flex min-h-target items-center type-ui underline underline-offset-4">
              Doubtful items
            </Link>
          )}
        </span>
      }
    >
      {packs.length > 0 && (
        <section aria-labelledby="packs" className="mb-12">
          <h2 id="packs" className="border-b border-border-strong pb-2 type-heading">
            Packs
          </h2>
          <ul>
            {packs.map((p) => (
              <Pack key={p.id} pack={p} shown={p.id === where.pack} onShow={() => show(p.id === where.pack ? null : p.id)} onChanged={collections.reload} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="list">
        <h2 id="list" tabIndex={-1} data-quiet-focus className="mb-3 type-heading">
          {pack ? pack.title : track === 'en' ? 'All English items' : 'All words'}
        </h2>
        {pack && <Intro key={pack.id} id={pack.id} track={pack.track} />}
        {pack && (
          <Button onClick={() => show(null)} className="mb-2">
            Show everything
          </Button>
        )}
        <TextField label="Search" type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} />

        {list.state.status === 'loading' && <Skeleton />}
        {list.state.status === 'error' && (
          <div className="mt-6">
            <Failed message={list.state.message} onRetry={list.retry} />
          </div>
        )}
        {list.state.status === 'ready' && (
          <>
            <p role="status" className="my-3 type-data text-ink-muted">
              {list.state.data.total > 0
                ? pageRange(list.state.data.asked.offset, list.state.data.hits.length, list.state.data.total)
                : list.state.data.asked.query
                  ? `Nothing matches “${list.state.data.asked.query}”.`
                  : 'Nothing here yet. Capture adds your own words.'}
              {list.state.data.folded && '. Nothing matched exactly, so ä and a, and ö and o, were treated alike.'}
            </p>
            {list.state.data.hits.length > 0 && <NoteList notes={list.state.data.hits} label={pack?.title ?? title} />}
            {list.state.data.total > PAGE_SIZE && (
              <nav aria-label="Pages" className="mt-4 flex gap-6">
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

function Intro({ id, track }: { id: string; track: Track }) {
  const { state } = useLoad(id, () => libraryApi.getChapter({ data: { id } }))
  return state.status === 'ready' && state.data.intro ? (
    <p className="mb-3 max-w-measure type-body">
      <Forms text={state.data.intro} lang={track} />
    </p>
  ) : null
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
    <li className="flex flex-wrap items-center justify-between gap-x-4 border-b border-border py-2">
      <span className="min-w-0">
        <span className="block type-reading">{pack.title}</span>
        <span className="flex gap-4 type-data text-ink-muted">
          {pack.started && <span className="text-ink">started</span>}
          <span>{settledWords(pack)}</span>
          {pack.cefr && <span>{pack.cefr}</span>}
        </span>
      </span>
      <span className="flex gap-3">
        <Button onClick={onShow}>
          {shown ? 'Hide words' : 'Show words'}<span className="sr-only">: {pack.title}</span>
        </Button>
        <Button variant="secondary" onClick={() => void toggle()}>
          {pack.started ? 'Stop new cards' : 'Start pack'}
          <span className="sr-only">: {pack.title}</span>
        </Button>
      </span>
      <p role="alert" className="w-full type-data text-terracotta">
        {error}
      </p>
    </li>
  )
}
