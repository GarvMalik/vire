import { createFileRoute } from '@tanstack/react-router'
import { TodayScreen } from '~/components/today/TodayScreen'

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'Today · Vire' }] }),
  component: TodayScreen,
})
