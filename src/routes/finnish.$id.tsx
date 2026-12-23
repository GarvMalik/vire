import { createFileRoute } from '@tanstack/react-router'
import { ChapterScreen } from '~/components/finnish/ChapterScreen'

export const Route = createFileRoute('/finnish/$id')({
  head: () => ({ meta: [{ title: 'Chapter · Vire' }] }),
  component: Chapter,
})

function Chapter() {
  const { id } = Route.useParams()
  return <ChapterScreen key={id} id={id} />
}
