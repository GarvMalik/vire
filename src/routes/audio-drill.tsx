import { createFileRoute } from '@tanstack/react-router'
import { AudioDrillScreen } from '~/components/audio/AudioDrill'

export const Route = createFileRoute('/audio-drill')({
  validateSearch: (search: Record<string, unknown>) => ({
    collection: typeof search.collection === 'string' && search.collection.trim() !== '' ? search.collection : undefined,
  }),
  head: () => ({ meta: [{ title: 'Audio drill · Vire' }] }),
  component: AudioDrillRoute,
})

function AudioDrillRoute() {
  const { collection } = Route.useSearch()
  return <AudioDrillScreen collectionId={collection} />
}
