import { createFileRoute } from '@tanstack/react-router'
import { ReviewScreen } from '~/components/review/ReviewScreen'

// Rendered in the browser only: a server-rendered card would carry its answer in the page (REQ-006).
export const Route = createFileRoute('/review')({
  // `drill`: a contrast drill of that confusion set instead of the day's session.
  validateSearch: (search: Record<string, unknown>): { drill?: string } => (typeof search.drill === 'string' ? { drill: search.drill } : {}),
  head: () => ({ meta: [{ title: 'Review · Vire' }] }),
  ssr: false, component: Review,
})

function Review() {
  const { drill } = Route.useSearch()
  return <ReviewScreen key={drill ?? ''} drill={drill ?? null} />
}
