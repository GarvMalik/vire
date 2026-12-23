import { createFileRoute } from '@tanstack/react-router'
import { PlainPage } from '~/components/shell/Page'

export const Route = createFileRoute('/memory')({
  head: () => ({ meta: [{ title: 'Memory · Vire' }] }),
  component: () => <PlainPage title="Memory">Your recall, review load and weakest areas will be shown here.</PlainPage>,
})
