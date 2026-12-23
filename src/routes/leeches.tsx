import { createFileRoute } from '@tanstack/react-router'
import { LeechScreen } from '~/components/leeches/LeechScreen'

export const Route = createFileRoute('/leeches')({
  head: () => ({ meta: [{ title: 'Cards that keep slipping · Vire' }] }),
  component: LeechScreen,
})
