import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { WordsScreen } from '~/components/words/WordsScreen'

export const Route = createFileRoute('/english/')({
  head: () => ({ meta: [{ title: 'English · Vire' }] }),
  // `pack`: the pack a link leads to. Named also when it is not valid, or the router hands on what it was given.
  validateSearch: (search: Record<string, unknown>): { pack?: string | undefined } => ({ pack: z.uuid().safeParse(search.pack).data }),
  component: EnglishPage,
})

function EnglishPage() {
  const { pack } = Route.useSearch()
  return <WordsScreen key="english" title="English" track="en" open={pack ?? null} />
}
