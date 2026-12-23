import { createFileRoute } from '@tanstack/react-router'
import { WordsScreen } from '~/components/words/WordsScreen'

export const Route = createFileRoute('/words/')({
  head: () => ({ meta: [{ title: 'Words · Vire' }] }),
  component: () => <WordsScreen key="words" title="Words" track={null} />,
})
