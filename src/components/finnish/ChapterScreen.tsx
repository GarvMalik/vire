import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import type { Example } from '~/lib/shared/card'
import type { ChapterView } from '~/lib/shared/library'
import { PlayButtons, PlayerProvider } from '../audio/Play'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Registers } from '../Registers'
import { Forms, Gloss } from '../review/Forms'
import { Back } from '../shell/Back'
import { useSettings } from '../shell/settings'
import { BUTTON, Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad, useTitle } from '../useLoad'
import { OwnControls } from '../words/Collections'
import { NoteList } from '../words/NoteList'
import { decisionTable } from './decision'
import { DecisionTree } from './DecisionTree'
import { PracticeRun } from './PracticeRun'
import { ReferenceTable } from './ReferenceTable'
import { settledWords } from './toc'
import { TryIt } from './TryIt'

const BUILD_HEADING = 'Build the sentence'

/** A line of the text column, with its note in the margin column from 1200px and under it below that. */
function Row({ note, className = '', children }: { note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={`margin:grid margin:grid-cols-reading margin:items-start margin:gap-x-6 ${className}`}>
      <div className="min-w-0 max-w-measure">{children}</div>
      {note && <div className="mt-2 max-w-measure margin:mt-0">{note}</div>}
    </div>
  )
}

function show(id: string) {
  const target = document.getElementById(id)
  target?.scrollIntoView()
  target?.focus({ preventScroll: true })
}

/** A link to a place on this page. It takes the place of the present address, so that "Back" still leads to the page before. */
function Jump({ to, children }: { to: string; children: string }) {
  const router = useRouter()
  return (
    <a
      href={`#${to}`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        void router.navigate({ to: '.', hash: to, replace: true }).then(() => show(to))
      }}
      className="block py-1 type-ui text-ink-muted underline-offset-4 pointer-fine:hover:underline"
    >
      {children}
    </a>
  )
}

/** A page of a grammar book: the asymmetrical grid of DESIGN.md 3. */
export function ChapterScreen({ id }: { id: string }) {
  const { state, retry, set, reload } = useLoad(id, () => libraryApi.getChapter({ data: { id } }))
  useTitle(state.status === 'ready' ? state.data.title : null)

  return (
    <PlayerProvider>
      <main id="content" tabIndex={-1} data-quiet-focus className="mx-auto w-full max-w-reading flex-1 px-5 py-8 lg:px-12 lg:py-16">
        <Back to="/finnish" />
        {state.status !== 'ready' && <h1 className="type-title">Chapter</h1>}
        {state.status === 'loading' && <Skeleton />}
        {state.status === 'error' && (
          <div className="mt-8">
            <Failed message={state.message} onRetry={retry} />
          </div>
        )}
        {state.status === 'ready' && <Chapter view={state.data} onChange={set} onItems={reload} />}
      </main>
    </PlayerProvider>
  )
}

function Chapter({ view, onChange, onItems }: { view: ChapterView; onChange: (view: ChapterView) => void; onItems: () => void }) {
  const { body } = view
  const tree = decisionTable(view.key, body)
  const builds = body?.sections.flatMap((s) => s.exercises ?? []).filter((e) => e.kind === 'build').map((exercise) => ({ exercise, cardId: null })) ?? []

  // A link to a section arrives before the chapter does.
  useEffect(() => {
    if (!/^#(section-\d+|build)$/.test(window.location.hash)) return
    show(window.location.hash.slice(1))
  }, [])

  return (
    <article>
      <Row
        note={
          <div className="border-t border-border-strong pt-3">
            <Start view={view} onChange={onChange} />
            {body && body.sections.length > 1 && (
              <nav aria-label="On this page" className="mt-4 hidden margin:block">
                <ul>
                  {body.sections.map((section, i) => (
                    <li key={i}>
                      <Jump to={`section-${i + 1}`}>{section.heading}</Jump>
                    </li>
                  ))}
                  {builds.length > 0 && (
                    <li>
                      <Jump to="build">{BUILD_HEADING}</Jump>
                    </li>
                  )}
                </ul>
              </nav>
            )}
          </div>
        }
      >
        <h1 className="type-title">{view.title}</h1>
        {body && (
          <p className="mt-6 type-reading">
            <Forms text={body.idea} lang="fi" />
          </p>
        )}
      </Row>

      {body?.sections.map((section, i) => (
        <section key={i} aria-labelledby={`section-${i + 1}`} className="mt-12">
          <Row>
            <h2 id={`section-${i + 1}`} tabIndex={-1} data-quiet-focus className="type-heading">
              {section.heading}
            </h2>
            <p className="mt-3 type-body">
              <Forms text={section.text} lang="fi" />
            </p>
          </Row>
          {section.examples.map((example, e) => (
            <ExampleRow key={e} example={example} />
          ))}
          {section.table && (
            <Row>
              <ReferenceTable table={section.table} />
            </Row>
          )}
          {tree && section.table === tree && (
            <Row>
              <DecisionTree table={tree} />
            </Row>
          )}
          {section.exercises?.map((e) => e.kind === 'try' && (
            <Row key={e.slug}>
              <TryIt chapterId={view.id} exercise={e} />
            </Row>
          ))}
        </section>
      ))}

      {builds.length > 0 && (
        <section aria-labelledby="build" className="mt-16">
          <Row>
            <h2 id="build" tabIndex={-1} data-quiet-focus className="mb-3 type-heading">
              {BUILD_HEADING}
            </h2>
            <PracticeRun chapterId={view.id} items={builds} />
          </Row>
        </section>
      )}

      {view.related.length > 0 && body && (
        <section aria-labelledby="confused" className="mt-16">
          <Row>
            <h2 id="confused" className="type-heading">
              Easy to confuse with
            </h2>
            <ul className="mt-3 border-t border-border-strong">
              {view.related.map((other) => (
                <li key={other.id} className="border-b border-border py-3">
                  <Link to="/finnish/$id" params={{ id: other.id }} className="inline-flex min-h-target items-center type-reading underline underline-offset-4">
                    {other.title}
                  </Link>
                  <p className="type-body text-ink-muted">
                    <Forms text={body.confusedWith.find((c) => c.key === other.key)?.why ?? ''} lang="fi" />
                  </p>
                </li>
              ))}
            </ul>
          </Row>
        </section>
      )}

      <section aria-labelledby="practised" className="mt-16">
        <Row>
          <h2 id="practised" className="mb-3 type-heading">
            What you practise
          </h2>
          {view.key === null && <OwnControls view={view} onChanged={onItems} />}
          {view.notes.length > 0 ? (
            <NoteList notes={view.notes} label="What you practise" />
          ) : (
            <p className="type-body text-ink-muted">{view.key === null ? 'No items yet. Add items to practise them here.' : 'This chapter has no cards.'}</p>
          )}
        </Row>
      </section>
    </article>
  )
}

function ExampleRow({ example }: { example: Example }) {
  const { regionalNotes } = useSettings()
  const regional = regionalNotes ? example.regional : null
  return (
    <Row
      className="mt-6 border-t border-border pt-3"
      note={
        (example.gloss || regional) && (
          <>
            {example.gloss && (
              <p className="type-body text-ink-muted">
                <Gloss text={example.gloss} lang="fi" />
              </p>
            )}
            {regional && (
              <div className="mt-2 border-t border-border pt-2">
                <p className="type-data text-ink-muted">Heard around Tampere. For listening, not needed in YKI answers.</p>
                <p lang="fi" className="type-reading">
                  {regional}
                </p>
              </div>
            )}
          </>
        )
      }
    >
      <Registers example={example} lang="fi" tools={(text, _register, name) => <PlayButtons text={text} lang="fi" name={name} />} />
    </Row>
  )
}

/** Practice-Just-This (R8.3.4) plus "Start this chapter" / "Stop new cards" (REQ-024). */
function Start({ view, onChange }: { view: ChapterView; onChange: (view: ChapterView) => void }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState('')
  const [batch, setBatch] = useState(10)
  const caughtUp = view.total > 0 && view.settled >= view.total
  const toggle = async () => {
    if (busy) return
    setBusy(true)
    const result = await call(() => libraryApi.startCollection({ data: { id: view.id, started: !view.started } }))
    setBusy(false)
    if (!result.ok) return setSaid(result.error.message)
    setSaid(result.data.started ? 'Started. Its new cards come up in Today.' : 'No new cards from here. Cards you have seen stay in review.')
    onChange({ ...view, ...result.data })
  }
  return (
    <>
      <p className="mb-3 flex flex-wrap gap-x-4 type-data text-ink-muted">
        {view.cefr && <span>{view.cefr}</span>}
        <span>{settledWords(view)}</span>
        {view.started && <span className="text-ink">started</span>}
      </p>
      {view.total > 0 && (
        <div className="mb-3 flex flex-col items-start gap-2">
          <Link
            to="/review"
            search={
              caughtUp
                ? { collection: view.id, mode: 'cram', preset: 'all' }
                : { collection: view.id, mode: 'scheduled', maxNew: batch }
            }
            className={BUTTON.primary}
          >
            Practise this chapter
          </Link>
          {!caughtUp && (
            <div role="group" aria-label="New cards per session" className="flex items-center gap-2 type-data text-ink-muted">
              <span>New batch:</span>
              {([5, 10, 20] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={batch === n}
                  onClick={() => setBatch(n)}
                  className={`min-h-target min-w-target px-2 type-data ${batch === n ? 'text-ink underline underline-offset-4' : 'text-ink-muted pointer-fine:hover:text-ink'}`}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
          <Link to="/review" search={{ collection: view.id, mode: 'cram', preset: 'all' }} className={BUTTON.quiet}>
            Drill all (no schedule change)
          </Link>
          <Link to="/audio-drill" search={{ collection: view.id }} className={BUTTON.quiet}>
            Audio drill (hands-free)
          </Link>
        </div>
      )}
      <Button variant={view.total > 0 ? 'secondary' : view.started ? 'secondary' : 'primary'} aria-disabled={busy} onClick={() => void toggle()}>
        {view.started ? 'Stop new cards' : 'Start this chapter'}
      </Button>
      <p role="status" className="mt-2 type-data text-ink-muted">
        {said}
      </p>
    </>
  )
}
