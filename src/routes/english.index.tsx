/** The section was called English until 2026-12-24. Old addresses lead on. */
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

export const Route = createFileRoute('/english/')({
  validateSearch: (search: Record<string, unknown>): { pack?: string | undefined } => ({ pack: z.uuid().safeParse(search.pack).data }),
  beforeLoad: ({ search }) => {
    throw redirect({ to: '/decks', search, replace: true })
  },
})
