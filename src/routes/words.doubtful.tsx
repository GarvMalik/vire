import { createFileRoute } from '@tanstack/react-router'
import { DoubtfulScreen } from '~/components/words/DoubtfulScreen'

export const Route = createFileRoute('/words/doubtful')({
  head: () => ({ meta: [{ title: 'Doubtful items · Vire' }] }),
  component: DoubtfulScreen,
})
