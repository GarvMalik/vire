import { createFileRoute } from '@tanstack/react-router'
import { NoteScreen } from '~/components/words/NoteScreen'

export const Route = createFileRoute('/words/$id')({
  head: () => ({ meta: [{ title: 'Item · Vire' }] }),
  component: Note,
})

function Note() {
  const { id } = Route.useParams()
  return <NoteScreen key={id} id={id} under="/words" />
}
