import { Link } from '@tanstack/react-router'
import { libraryApi } from '../library-client'
import { Page } from '../shell/Page'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { byDomain, settledWords } from './toc'

/** The table of contents of DESIGN.md 4.4. */
export function FinnishScreen() {
  const { state, retry } = useLoad('collections', () => libraryApi.listCollections(), true)
  const groups = state.status === 'ready' ? byDomain(state.data) : []

  return (
    <Page title="Finnish">
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && groups.length === 0 && <p className="max-w-measure type-body text-ink-muted">There are no chapters yet.</p>}
      <div className="flex flex-col gap-12">
        {groups.map((group) => (
          <section key={group.title}>
            <h2 className="border-b border-border-strong pb-2 type-heading">{group.title}</h2>
            <ul>
              {group.chapters.map((chapter) => (
                <li key={chapter.id}>
                  <Link
                    to="/finnish/$id"
                    params={{ id: chapter.id }}
                    className="flex min-h-target flex-wrap items-baseline justify-between gap-x-6 border-b border-border py-3 pointer-fine:hover:bg-surface"
                  >
                    <span className="type-reading">{chapter.title}</span>
                    <span className="ml-auto flex gap-4 type-data text-ink-muted">
                      {chapter.started && <span className="text-ink">started</span>}
                      <span>{settledWords(chapter)}</span>
                      {chapter.cefr && <span>{chapter.cefr}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Page>
  )
}
