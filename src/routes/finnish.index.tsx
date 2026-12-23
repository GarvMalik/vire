import { createFileRoute } from '@tanstack/react-router'
import { FinnishScreen } from '~/components/finnish/FinnishScreen'

export const Route = createFileRoute('/finnish/')({
  head: () => ({ meta: [{ title: 'Finnish · Vire' }] }),
  component: FinnishScreen,
})
