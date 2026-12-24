import { Link, useNavigate } from '@tanstack/react-router'
import { BookText, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { TodayView } from '~/lib/shared/study'
import { call } from '../call'
import { NextChapter } from '../finnish/NextChapter'
import { useShortcuts } from '../keys/KeyboardProvider'
import { libraryApi } from '../library-client'
import { LeechLine } from '../leeches/LeechLine'
import { dayName, whenAt } from '../review/format'
import { Page } from '../shell/Page'
import { studyApi } from '../study-client'
import { BUTTON, Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; today: TodayView; now: number }

const total = (t: TodayView) => t.due.fi + t.due.en + t.fresh.fi + t.fresh.en

/** There are cards to start on, or a session that was left part way. */
const canStudy = (t: TodayView) => total(t) > 0 || t.openSessionId !== null

export function TodayScreen() {
  const [state, setState] = useState<State>({ status: 'loading' })
  const navigate = useNavigate()

  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let current = true
    void call(() => studyApi.getToday()).then((result) => {
      if (!current) return
      setState(result.ok ? { status: 'ready', today: result.data, now: Date.now() } : { status: 'error', message: result.error.message })
    })
    return () => {
      current = false
    }
  }, [attempt])

  useShortcuts((command) => {
    if (command.type !== 'primary' || state.status !== 'ready' || !canStudy(state.today)) return false
    void navigate({ to: '/review' })
    return true
  })

  const day = state.status === 'ready' ? <p className="type-data text-ink-muted">{dayName(state.today.studyDay)}</p> : null

  return (
    <Page title="Today" aside={day}>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && (
        <>
          <p role="alert" className="type-reading">
            {state.message}
          </p>
          <Button
            variant="secondary"
            className="mt-6"
            onClick={() => {
              setState({ status: 'loading' })
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </Button>
        </>
      )}
      {state.status === 'ready' && <Ready today={state.today} now={state.now} />}
    </Page>
  )
}

/** Not needed for study, so a failure to read it is not worth a message here. */
function SuggestedChapter() {
  const { state } = useLoad('collections', () => libraryApi.listCollections(), true)
  return state.status === 'ready' ? <NextChapter collections={state.data} className="mt-4" showPractise /> : null
}

function Ready({ today, now }: { today: TodayView; now: number }) {
  const count = total(today)
  // No due time and nothing to do: no started chapter or pack has a card.
  const nothingStarted = count === 0 && today.openSessionId === null && today.nextDueAt === null
  const rows = [
    { label: 'Finnish, standard and spoken', count: today.due.fi + today.fresh.fi, fresh: today.fresh.fi },
    { label: 'Decks', count: today.due.en + today.fresh.en, fresh: today.fresh.en },
  ]
  return (
    <>
      {today.contentSyncWarning && (
        <p role="status" className="mb-4 border-l-2 border-ochre pl-3 type-body text-ink-muted">
          {today.contentSyncWarning}
        </p>
      )}
      {count > 0 ? (
        <p className="type-reading">
          {count} to review, about {today.estimatedMinutes === 1 ? '1 minute' : `${today.estimatedMinutes} minutes`}
        </p>
      ) : (
        <div className="border-b border-border-strong pb-4">
          <p className="type-reading">
            {today.openSessionId !== null ? 'Your session is not finished.' : nothingStarted ? 'Nothing is started yet.' : 'Nothing to review now.'}
          </p>
          {nothingStarted && <p className="mt-2 type-body text-ink-muted">Start a Finnish chapter, and its cards come up here.</p>}
          {today.openSessionId === null && today.nextDueAt !== null && <p className="mt-2 type-body text-ink-muted">The next card is ready {whenAt(today.nextDueAt, now)}.</p>}
        </div>
      )}
      {count > 0 && (
        <ul className="mt-4 border-y border-border-strong">
          {rows
            .filter((r) => r.count > 0)
            .map((r) => (
              <li key={r.label} className="flex items-baseline justify-between gap-4 border-t border-border py-3 first:border-t-0">
                <span className="type-body">{r.label}</span>
                <span className="flex shrink-0 gap-4 whitespace-nowrap type-data">
                  {r.fresh > 0 && <span className="text-ink-subtle">{r.fresh === r.count ? 'all new' : `${r.fresh} new`}</span>}
                  <span>{r.count}</span>
                </span>
              </li>
            ))}
        </ul>
      )}
      {today.newHeldBack && <p className="mt-3 type-body text-ink-muted">New cards are held back until the backlog is smaller.</p>}

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        {canStudy(today) && (
          <Link to="/review" className={BUTTON.primary} aria-keyshortcuts="Space">
            {today.openSessionId ? 'Continue' : 'Start'} <Kbd onAccent>Space</Kbd>
          </Link>
        )}
        <Link to="/finnish" className={nothingStarted ? BUTTON.primary : BUTTON.quiet}>
          <BookText size={18} strokeWidth={1.5} aria-hidden="true" />
          {nothingStarted ? 'Choose a chapter' : 'Browse chapters'}
        </Link>
        <Link to="/capture" className={BUTTON.quiet}>
          <Plus size={18} strokeWidth={1.5} aria-hidden="true" />
          Add something
        </Link>
      </div>

      <SuggestedChapter />

      <LeechLine count={today.leeches} />

      {today.contrast.length > 0 && (
        <section className="mt-12">
          <h2 className="type-heading">Contrast</h2>
          <p className="mt-1 type-body text-ink-muted">Chapters that are easy to mix up, in one round.</p>
          <ul className="mt-3 border-t border-border">
            {today.contrast.map((drill) => (
              <li key={drill.setId} className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div>
                  <p className="type-body">{drill.title}</p>
                  <p className="type-data text-ink-muted">{drill.cards === 1 ? '1 card' : `${drill.cards} cards`}</p>
                </div>
                <Link to="/review" search={{ drill: drill.setId }} className={`${BUTTON.secondary} shrink-0`}>
                  Start <span className="sr-only">contrast drill: {drill.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {today.acquiring.length > 0 && (
        <section className="mt-12">
          <h2 className="type-heading">Acquiring now</h2>
          <ul className="mt-3 border-t border-border">
            {today.acquiring.map((c) => (
              <li key={c.collectionId} className="flex flex-col gap-x-4 border-b border-border py-3 sm:flex-row sm:items-baseline sm:justify-between">
                <span className="type-body">{c.title}</span>
                <span className="type-data text-ink-muted">
                  {c.settled} of {c.total} settled
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
