import { Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import type { Track } from '~/lib/shared/card'
import { NO_FILTERS, PAGE_SIZE, type CollectionSummary, type Filters } from '~/lib/shared/library'
import { call } from '../call'
import { settledWords } from '../finnish/toc'
import { libraryApi } from '../library-client'
import { Forms } from '../review/Forms'
import { BackIcon } from '../shell/Back'
import { Page } from '../shell/Page'
import { BUTTON, Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { Tabs, type TabItem } from '../ui/Tabs'
import { useLoad } from '../useLoad'
import { MakeCollection, OwnControls } from './Collections'
import { FilterBar } from './FilterBar'
import { isFiltered } from './filters'
import { pageRange } from './format'
import { packGroups } from './groups'
import { NoteList } from './NoteList'

export type WordsTab = 'packs' | 'all'

type Where = { query: string; offset: number; pack: string | null; filters: Filters; tab: WordsTab }
const EVERYTHING: Where = { query: '', offset: 0, pack: null, filters: NO_FILTERS, tab: 'packs' }
/** Where each list was left, so that going back from an item returns there. In memory only. */
const left: Record<string, Where> = {}
let arriving = false
/** Makes the next visit to Words or Decks open at one pack. */
export function leaveAt(track: Track, pack: string) {
  arriving = true
  left[track === 'fi' ? 'Words' : 'Decks'] = { ...EVERYTHING, pack, tab: 'packs' }
}

/** Focuses the list heading after opening a pack or turning pages. */
function toList() {
  const heading = document.getElementById('list')
  heading?.focus({ preventScroll: true })
  heading?.closest('section')?.scrollIntoView()
}

/** Words is for Finnish. Decks holds everything else. Two underline tabs: Packs | All words/items (R8.3.2). */
export function WordsScreen({
  title,
  track,
  open = null,
  initialTab,
}: {
  title: 'Words' | 'Decks'
  track: Track
  /** The pack in the address, for a window that starts here. */
  open?: string | null
  initialTab?: WordsTab | undefined
}) {
  const routePath = title === 'Words' ? '/words' : '/decks'
  const [arrived] = useState(() => open !== null && left[title] === undefined)
  const [where, setWhere] = useState<Where>(() => {
    const base = left[title] ?? { ...EVERYTHING, pack: open }
    if (open !== null) return { ...base, pack: open }
    if (initialTab !== undefined) return { ...base, tab: initialTab, pack: null }
    return base
  })
  const [now] = useState(() => Date.now())
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})
  const [groupOverride, setGroupOverride] = useState<boolean | null>(null)
  const navigate = useNavigate()

  // Sync URL ?tab when switching tabs without an open pack; clear ?pack once read.
  useEffect(() => {
    if (open !== null) void navigate({ to: routePath, search: {}, replace: true, resetScroll: false })
  }, [open, routePath, navigate])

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

  const collections = useLoad(
    'collections',
    async () => {
      const result = await libraryApi.listCollections()
      // A pack that is not there, from an old address, gives way to the whole list.
      if (result.ok) setWhere((w) => (w.pack !== null && w.pack === open && !result.data.some((c) => c.id === w.pack) ? { ...EVERYTHING, tab: 'all' } : w))
      return result
    },
    true,
  )
  const doubtful = useLoad('doubtful-list', () => libraryApi.listDoubtful(), true)
  const doubtfulCount = doubtful.state.status === 'ready' ? doubtful.state.data.length : 0

  const collectionsLoading = collections.state.status === 'loading'
  const packs = collections.state.status === 'ready' ? collections.state.data.filter((c) => c.kind === 'deck' && c.track === track) : []
  const pack = packs.find((p) => p.id === where.pack)
  const activeTab: WordsTab = !collectionsLoading && packs.length === 0 ? 'all' : where.tab
  const showingList = pack !== undefined || activeTab === 'all'

  const list = useLoad(
    `${title} ${showingList} ${where.pack} ${Object.values(where.filters).join(' ')} ${where.offset} ${where.query}`,
    async () => {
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

  const ready = pack !== undefined && list.state.status === 'ready'
  useEffect(() => {
    if (!ready || !(arriving || arrived)) return
    arriving = false
    const frame = requestAnimationFrame(toList)
    return () => cancelAnimationFrame(frame)
  }, [ready, arrived])

  const selectTab = (next: WordsTab) => {
    setWhere((w) => ({ ...w, tab: next, pack: null, offset: 0 }))
    void navigate({ to: routePath, search: next === 'packs' ? {} : { tab: next }, replace: true, resetScroll: false })
  }

  const showPack = (id: string | null) => {
    setTyped('')
    setWhere((w) => ({ ...EVERYTHING, tab: w.tab, pack: id }))
    requestAnimationFrame(toList)
  }

  /** Closes the pack and goes to its row, where it was opened. */
  const backToPacks = (id: string) => {
    setTyped('')
    setWhere({ ...EVERYTHING, tab: 'packs', pack: null })
    void navigate({ to: routePath, search: {}, replace: true, resetScroll: false })
    requestAnimationFrame(() => document.getElementById(`pack-${id}`)?.focus())
  }

  const page = (offset: number) => {
    setWhere((w) => ({ ...w, offset }))
    toList()
  }

  const focusSearch = () => {
    if (!showingList) {
      selectTab('all')
      requestAnimationFrame(() => document.querySelector<HTMLElement>('#content input[type=search]')?.focus())
    } else {
      document.querySelector<HTMLElement>('#content input[type=search]')?.focus()
    }
  }

  const groups = packGroups(packs)
  const hasNamedGroups = groups.some((g) => g.title !== null)
  const anyStartedInGroups = groups.some((g) => g.packs.some((p) => p.started))

  const isGroupOpen = (groupTitle: string, index: number, groupPacks: readonly CollectionSummary[]): boolean => {
    if (groupTitle in expandedGroups) return Boolean(expandedGroups[groupTitle])
    if (groupOverride !== null) return groupOverride
    if (groupTitle === 'Your own decks') return true
    if (anyStartedInGroups) return groupPacks.some((p) => p.started)
    return index === 0
  }

  const allGroupsOpen = hasNamedGroups && groups.every((g, i) => g.title === null || isGroupOpen(g.title, i, g.packs))

  const toggleAllGroups = () => {
    const next = !allGroupsOpen
    setExpandedGroups({})
    setGroupOverride(next)
  }

  const tabItems: TabItem<WordsTab>[] = [
    { id: 'packs', label: 'Packs', count: packs.length },
    { id: 'all', label: title === 'Decks' ? 'All items' : 'All words' },
  ]

  return (
    <Page
      title={title}
      aside={
        <span className="flex flex-wrap items-center gap-x-4 gap-y-3 sm:gap-x-6">
          <Button onClick={focusSearch}>Search</Button>
          {doubtfulCount > 0 && (
            <Link to="/words/doubtful" className="inline-flex min-h-target items-center type-ui underline underline-offset-4">
              Doubtful items ({doubtfulCount})
            </Link>
          )}
          <MakeCollection
            kind="deck"
            track={track}
            onMade={(made) => {
              collections.reload()
              showPack(made.id)
            }}
          />
        </span>
      }
    >
      {pack === undefined && collectionsLoading && activeTab === 'packs' && <Skeleton />}
      {pack === undefined && packs.length > 0 && (
        <Tabs
          label={`${title} views`}
          items={tabItems}
          active={activeTab}
          onChange={selectTab}
          panelId={(id) => `${title.toLowerCase()}-panel-${id}`}
          className="mb-6"
        />
      )}

      {pack === undefined && activeTab === 'packs' && packs.length > 0 && (
        <section
          role="tabpanel"
          id={`${title.toLowerCase()}-panel-packs`}
          aria-labelledby="tab-packs"
          aria-label="Packs"
        >
          {hasNamedGroups && (
            <div className="mb-4 flex items-center justify-between gap-4">
              <p className="type-data text-ink-muted">
                {packs.length} {packs.length === 1 ? 'pack' : 'packs'} in {groups.length} groups
              </p>
              <Button onClick={toggleAllGroups}>{allGroupsOpen ? 'Collapse all' : 'Expand all'}</Button>
            </div>
          )}
          {groups.map((group, index) => {
            if (group.title === null) {
              return (
                <ul key="ungrouped">
                  {group.packs.map((p) => (
                    <Pack key={p.id} pack={p} shown={false} onShow={() => showPack(p.id)} onChanged={collections.reload} />
                  ))}
                </ul>
              )
            }
            const groupTitle = group.title
            const isOpen = isGroupOpen(groupTitle, index, group.packs)
            return (
              <PackGroupAccordion
                key={groupTitle}
                title={groupTitle}
                packs={group.packs}
                open={isOpen}
                onToggle={() => setExpandedGroups((prev) => ({ ...prev, [groupTitle]: !isOpen }))}
                onShowPack={showPack}
                onChanged={collections.reload}
              />
            )
          })}
        </section>
      )}

      {showingList && (
        <section
          role={pack === undefined ? 'tabpanel' : undefined}
          id={pack === undefined ? `${title.toLowerCase()}-panel-all` : undefined}
          aria-labelledby={pack === undefined ? 'tab-all' : 'list'}
        >
          {pack && (
            <Button onClick={() => backToPacks(pack.id)} className="mb-2">
              <BackIcon />
              Back to packs
            </Button>
          )}
          <h2 id="list" tabIndex={-1} data-quiet-focus className="mb-3 type-heading">
            {pack ? pack.title : title === 'Decks' ? 'All items' : 'All words'}
          </h2>
          {pack && <Deck key={pack.id} pack={pack} onChanged={() => (collections.reload(), list.reload())} />}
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
              {list.state.data.hits.length > 0 && (
                <NoteList notes={list.state.data.hits} label={pack?.title ?? title} now={list.state.data.asked.filters.order === 'seen' ? now : undefined} />
              )}
              {list.state.data.total > PAGE_SIZE && (
                <nav aria-label="Pages" className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
                  <Button
                    variant="secondary"
                    className="aria-disabled:text-ink-subtle"
                    aria-disabled={where.offset === 0}
                    onClick={() => where.offset > 0 && page(Math.max(0, where.offset - PAGE_SIZE))}
                  >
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
      )}
    </Page>
  )
}

function PackGroupAccordion({
  title,
  packs,
  open,
  onToggle,
  onShowPack,
  onChanged,
}: {
  title: string
  packs: readonly CollectionSummary[]
  open: boolean
  onToggle: () => void
  onShowPack: (id: string) => void
  onChanged: () => void
}) {
  const panelId = useId()
  const settled = packs.reduce((sum, p) => sum + p.settled, 0)
  const total = packs.reduce((sum, p) => sum + p.total, 0)
  return (
    <div className="border-t border-border-strong first:border-t-0">
      <h3 className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="flex min-h-target w-full items-center justify-between gap-4 py-3 text-left pointer-fine:hover:text-fjord"
        >
          <span className="min-w-0">
            <span className="block type-heading text-ink">{title}</span>
            <span className="block type-data text-ink-muted">
              {packs.length} {packs.length === 1 ? 'pack' : 'packs'} · {settled} of {total} settled
            </span>
          </span>
          <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 text-ink-muted ${open ? 'rotate-180' : ''}`} />
        </button>
      </h3>
      {open && (
        <ul id={panelId} className="pb-4">
          {packs.map((p) => (
            <Pack key={p.id} pack={p} shown={false} onShow={() => onShowPack(p.id)} onChanged={onChanged} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** What the shown pack is for, Practice-Just-This controls (R8.3.4), and own-deck controls. */
function Deck({ pack, onChanged }: { pack: CollectionSummary; onChanged: () => void }) {
  const { state, reload } = useLoad(pack.id, () => libraryApi.getPack({ data: { id: pack.id } }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const defaultNew = pack.track === 'fi' ? 10 : 5
  const caughtUp = pack.total > 0 && pack.settled >= pack.total

  const toggle = async () => {
    if (busy) return
    setBusy(true)
    const result = await call(() => libraryApi.startCollection({ data: { id: pack.id, started: !pack.started } }))
    setBusy(false)
    if (!result.ok) return setError(result.error.message)
    setError('')
    reload()
    onChanged()
  }

  return (
    <div className="mb-6">
      <p className="mb-3 flex flex-wrap gap-x-4 type-data text-ink-muted">
        {pack.cefr && <span>{pack.cefr}</span>}
        <span>{settledWords(pack)}</span>
        {pack.started && <span className="text-ink">started</span>}
      </p>
      {state.status === 'ready' && state.data.intro && (
        <p className="mb-4 max-w-measure type-body">
          <Forms text={state.data.intro} lang={pack.track} />
        </p>
      )}
      {pack.total > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-border py-3">
          <Link
            to="/review"
            search={
              caughtUp
                ? { collection: pack.id, mode: 'cram', preset: 'all' }
                : { collection: pack.id, mode: 'scheduled', maxNew: defaultNew }
            }
            className={BUTTON.primary}
          >
            Practise this pack
          </Link>
          <Link to="/review" search={{ collection: pack.id, mode: 'cram', preset: 'all' }} className={BUTTON.quiet}>
            Drill all (no schedule change)
          </Link>
          <Link to="/audio-drill" search={{ collection: pack.id }} className={BUTTON.quiet}>
            Audio drill (hands-free)
          </Link>
          <Button variant="secondary" aria-disabled={busy} onClick={() => void toggle()}>
            {pack.started ? 'Stop new cards' : 'Start pack'}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="mb-3 type-data text-terracotta">
          {error}
        </p>
      )}
      {state.status === 'ready' && state.data.key === null && (
        <OwnControls
          view={state.data}
          onChanged={() => {
            reload()
            onChanged()
          }}
        />
      )}
    </div>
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
        {/* Choice #1 preserved: Show words stacked above Start pack at right on phone with tight py-2 spacing. */}
        <span className="ml-auto flex max-w-full flex-col items-end sm:flex-row sm:gap-3">
          <Button id={`pack-${pack.id}`} onClick={onShow}>
            {shown ? 'Hide words' : 'Show words'}
            <span className="sr-only">: {pack.title}</span>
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
