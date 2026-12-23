import { createFileRoute } from '@tanstack/react-router'
import { ReviewScreen } from '~/components/review/ReviewScreen'

// Rendered in the browser only: a server-rendered card would carry its answer in the page (REQ-006).
export const Route = createFileRoute('/review')({
  head: () => ({ meta: [{ title: 'Review · Vire' }] }),
  ssr: false, component: ReviewScreen,
})
