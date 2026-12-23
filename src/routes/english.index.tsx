import { createFileRoute } from '@tanstack/react-router'
import { WordsScreen } from '~/components/words/WordsScreen'

export const Route = createFileRoute('/english/')({
  head: () => ({ meta: [{ title: 'English · Vire' }] }),
  component: () => <WordsScreen key="english" title="English" track="en" />,
})
