import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { WordsScreen, type WordsTab } from '~/components/words/WordsScreen'

export const Route = createFileRoute('/words/')({
  head: () => ({ meta: [{ title: 'Words · Vire' }] }),
  // `pack`: the pack a link leads to. Named also when it is not valid, or the router hands on what it was given.
  validateSearch: (search: Record<string, unknown>): { pack?: string | undefined; tab?: WordsTab | undefined } => {
    const pack = z.uuid().safeParse(search.pack).data
    const badPack = search.pack !== undefined && pack === undefined
    return {
      pack,
      tab: search.tab === 'packs' || search.tab === 'all' ? search.tab : badPack ? 'all' : undefined,
    }
  },
  component: WordsPage,
})

function WordsPage() {
  const { pack, tab } = Route.useSearch()
  return <WordsScreen key="words" title="Words" track="fi" open={pack ?? null} initialTab={tab} />
}
