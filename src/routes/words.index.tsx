import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { WordsScreen } from '~/components/words/WordsScreen'

export const Route = createFileRoute('/words/')({
  head: () => ({ meta: [{ title: 'Words · Vire' }] }),
  // `pack`: the pack a link leads to. Named also when it is not valid, or the router hands on what it was given.
  validateSearch: (search: Record<string, unknown>): { pack?: string | undefined } => ({ pack: z.uuid().safeParse(search.pack).data }),
  component: WordsPage,
})

function WordsPage() {
  const { pack } = Route.useSearch()
  return <WordsScreen key="words" title="Words" track={null} open={pack ?? null} />
}
