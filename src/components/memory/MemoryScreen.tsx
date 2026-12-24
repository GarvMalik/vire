import { Link } from '@tanstack/react-router'
import { useId, useRef, useState, type ReactNode } from 'react'
import type { MemoryStats } from '~/lib/shared/memory'
import type { LeechView, SuspendedList } from '~/lib/shared/remediation'
import { BringBack } from '../BringBack'
import { memoryApi } from '../memory-client'
import { Forms } from '../review/Forms'
import { Page } from '../shell/Page'
import { BUTTON, Button } from '../ui/Button'
import { NoteLink } from '../words/NoteList'
import { leaveAt } from '../words/WordsScreen'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { Bars, Calibration } from './Charts'
import { AsTable } from './DataTable'
import { binTick, calibrationFigure, count, forecastFigure, plural, s90Figure, weakestSentence, dayLabel } from './figures'

const LINK = 'inline-flex min-h-target items-center type-ui underline underline-offset-4'

export function MemoryScreen() {
  const [scope, setScope] = useState<'current' | 'all'>('current')
  const { state, retry } = useLoad(`memory ${scope}`, () => (scope === 'all' ? memoryApi.getLifetimeMemoryStats() : memoryApi.getMemoryStats()))
  return (
    <Page
      title="Memory"
      aside={
        <Link to="/settings" search={{ tab: 'memory' }} className={LINK}>
          Memory settings
        </Link>
      }
    >
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && (
        <>
          {state.data.epoch && state.data.epoch.count > 1 && (
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <p className="type-data text-ink-muted">
                {scope === 'current'
                  ? `Showing Epoch ${state.data.epoch.id} (${plural(state.data.reviews, 'review')}; ${plural(state.data.epoch.lifetimeReviews, 'lifetime review')}).`
                  : `Showing all ${state.data.epoch.count} epochs (${plural(state.data.epoch.lifetimeReviews, 'lifetime review')}).`}
              </p>
              <div className="flex gap-3">
                <Button variant={scope === 'current' ? 'primary' : 'secondary'} onClick={() => setScope('current')}>
                  Current epoch
                </Button>
                <Button variant={scope === 'all' ? 'primary' : 'secondary'} onClick={() => setScope('all')}>
                  All epochs (lifetime)
                </Button>
              </div>
            </div>
          )}
          <Figures stats={state.data} />
        </>
      )}
    </Page>
  )
}

function Figure({ title, sentence, children }: { title: string; sentence: string; children?: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="border-b border-border-strong pb-2 type-heading">
        {title}
      </h2>
      <p className="mt-3 mb-4 max-w-measure type-reading">{sentence}</p>
      {children}
    </section>
  )
}

export function Figures({ stats }: { stats: MemoryStats }) {
  const calibration = calibrationFigure(stats.calibration)
  const s90 = s90Figure(stats.s90)
  const forecast = forecastFigure(stats.forecast)
  return (
    <div className="flex flex-col gap-12">
      <Figure title="Predicted and recalled" sentence={calibration.sentence}>
        {calibration.enough && (
          <>
            <Calibration name={`Chart. ${calibration.sentence} The table below holds the numbers.`} floor={calibration.floor} points={calibration.points} />
            <p className="mt-1 type-data text-ink-muted">
              The dashed line is recall as predicted. A larger point holds more reviews.{calibration.points.some((p) => p.hollow) && ' A hollow point holds fewer than 10.'}
            </p>
            <AsTable caption="Predicted and recalled" head={['Predicted', 'Recalled', 'Reviews']} rows={calibration.rows} />
          </>
        )}
      </Figure>

      <Figure title="Days to 90% recall" sentence={s90.sentence}>
        {s90.enough && (
          <>
            {(['fi', 'en'] as const).map((track) => (
              <div key={track} className="mb-4">
                <h3 className="mb-1 type-ui">{track === 'fi' ? 'Finnish' : 'Decks'}</h3>
                <Bars
                  track={track}
                  name={`Chart of the cards in ${track === 'fi' ? 'Finnish' : 'Decks'} by days to 90% recall. The table below holds the numbers.`}
                  values={stats.s90.map((b) => b[track])}
                  top={s90.top}
                  ticks={stats.s90.map((b, at) => ({ at, text: binTick(b) }))}
                />
              </div>
            ))}
            <p className="type-data text-ink-muted">Cards by days, from the number shown up to the next.</p>
            <AsTable caption="Cards by days to 90% recall" head={['Days', 'Finnish', 'Decks']} rows={s90.rows} />
          </>
        )}
      </Figure>

      <Figure title="Next 30 days" sentence={forecast.sentence}>
        {forecast.enough && (
          <>
            <Bars
              name={`Chart. ${forecast.sentence} The table below holds the numbers.`}
              values={stats.forecast.map((d) => d.count)}
              top={forecast.top}
              ticks={stats.forecast.flatMap((d, at) => (at === 0 ? [{ at, text: 'today' }] : at === 14 || at === 29 ? [{ at, text: dayLabel(d.day) }] : []))}
            />
            <AsTable caption="Reviews in the next 30 days" head={['Day', 'Reviews']} rows={forecast.rows} />
          </>
        )}
      </Figure>

      <Figure title="Weakest areas" sentence={weakestSentence(stats.weakest, stats.reviews)}>
        {stats.weakest.length > 0 && <Weakest rows={stats.weakest} />}
      </Figure>

      <Leeches />
      <Suspended />
    </div>
  )
}

function Weakest({ rows }: { rows: MemoryStats['weakest'] }) {
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">Chapters and decks with the most lapses in the last 90 days</caption>
      <thead>
        <tr className="border-b border-border-strong type-data text-ink-muted">
          <th scope="col" className="py-2 pr-3 text-left wrap-anywhere">
            Chapter or deck
          </th>
          <th scope="col" className="py-2 pl-3 text-right">
            Lapses
          </th>
          <th scope="col" className="py-2 pl-3 text-right">
            Reviews
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.collectionId} className="border-b border-border align-baseline">
            <th scope="row" className="py-2 pr-3 text-left wrap-anywhere">
              {row.kind === 'chapter' ? (
                <Link to="/finnish/$id" params={{ id: row.collectionId }} className="block type-reading underline underline-offset-4">
                  {row.title}
                </Link>
              ) : (
                <Link
                  to={row.track === 'fi' ? '/words' : '/decks'}
                  search={{ pack: row.collectionId }}
                  onClick={(event) => {
                    // Another tab opens at the pack by its address, and changes nothing here.
                    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) leaveAt(row.track, row.collectionId)
                  }}
                  className="block type-reading underline underline-offset-4"
                >
                  {row.title}
                </Link>
              )}
              <div className="flex flex-wrap gap-x-4">
                <Link
                  to="/review"
                  search={{ collection: row.collectionId, mode: 'cram', preset: 'shakiest' }}
                  className={LINK}
                >
                  Practise weak cards<span className="sr-only">: {row.title}</span>
                </Link>
                {row.setId !== null && (
                  <Link to="/review" search={{ drill: row.setId }} className={LINK}>
                    Practise contrast<span className="sr-only">: {row.title}</span>
                  </Link>
                )}
              </div>
            </th>
            <td className="py-2 pl-3 text-right type-data">{count(row.lapses)}</td>
            <td className="py-2 pl-3 text-right type-data">{count(row.reviews)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Leeches() {
  const { state, retry } = useLoad('leeches', () => memoryApi.listLeeches())
  return (
    <section aria-labelledby="leeches">
      <h2 id="leeches" className="border-b border-border-strong pb-2 type-heading">
        Cards that keep slipping
      </h2>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && (
        <div className="mt-3">
          <Failed message={state.message} onRetry={retry} />
        </div>
      )}
      {state.status === 'ready' && <LeechList leeches={state.data} />}
    </section>
  )
}

function LeechList({ leeches }: { leeches: LeechView[] }) {
  if (leeches.length === 0) return <p className="mt-3 type-body text-ink-muted">No card is flagged as a leech.</p>
  return (
    <>
      <ul>
        {leeches.map((leech) => (
          <li key={leech.cardId} className="flex flex-col items-start gap-1 border-b border-border py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <span lang={leech.track} className="min-w-0 type-reading">
              {leech.lemma}
            </span>
            <span className="type-data text-ink-muted">
              {leech.collection ? `${leech.collection}, ` : ''}missed {plural(leech.misses, 'time')}
            </span>
          </li>
        ))}
      </ul>
      <Link to="/leeches" className={`${BUTTON.secondary} mt-4`}>
        Change how they ask
      </Link>
    </>
  )
}

/** Where a card that was put away is found again (REQ-008). */
function Suspended() {
  const { state, retry, reload } = useLoad('suspended', () => memoryApi.listSuspended())
  const [back, setBack] = useState<SuspendedList['cards'][number] | null>(null)
  const head = useRef<HTMLHeadingElement>(null)
  return (
    <section aria-labelledby="suspended">
      <h2 ref={head} id="suspended" tabIndex={-1} data-quiet-focus className="border-b border-border-strong pb-2 type-heading">
        Suspended cards
      </h2>
      <p role="status" className="type-data text-ink-muted">
        {back && (
          <>
            A card of <span lang={back.track}>{back.lemma}</span> is back in your reviews.
          </>
        )}
      </p>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && (
        <div className="mt-3">
          <Failed message={state.message} onRetry={retry} />
        </div>
      )}
      {state.status === 'ready' && (
        <SuspendedCards
          list={state.data}
          onBack={(card) => {
            setBack(card)
            // The row goes away, and focus must not go with it.
            head.current?.focus()
            reload()
          }}
        />
      )}
    </section>
  )
}

function SuspendedCards({ list, onBack }: { list: SuspendedList; onBack: (card: SuspendedList['cards'][number]) => void }) {
  if (list.total === 0) return <p className="mt-3 type-body text-ink-muted">No card is suspended.</p>
  return (
    <>
      <ul>
        {list.cards.map((card) => (
          <li key={card.cardId} className="flex flex-col gap-x-4 gap-y-3 border-b border-border py-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 wrap-break-word">
              <NoteLink note={{ id: card.noteId, track: card.track }} className="inline-flex min-h-target items-center type-reading underline underline-offset-4">
                <span lang={card.track}>{card.lemma}</span>
              </NoteLink>
              <p lang={card.prompt.lang} className="type-body text-ink-muted">
                <Forms text={card.prompt.text} lang={card.track} />
              </p>
            </div>
            <div className="sm:max-w-drawer sm:flex-none">
              <BringBack cardId={card.cardId} name={`${card.lemma}: ${card.prompt.text}`} lang={card.track} onDone={() => onBack(card)} />
            </div>
          </li>
        ))}
      </ul>
      {list.total > list.cards.length && (
        <p className="mt-3 type-body text-ink-muted">
          The newest {list.cards.length} of {count(list.total)}. The others can be brought back from their items.
        </p>
      )}
    </>
  )
}
