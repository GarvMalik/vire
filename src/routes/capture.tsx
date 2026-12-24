import { createFileRoute } from '@tanstack/react-router'
import { CapturePanel } from '~/components/capture/CapturePanel'
import { Page } from '~/components/shell/Page'

type CaptureSearch = { text?: string; source?: string }

export const Route = createFileRoute('/capture')({
  validateSearch: (search: Record<string, unknown>): CaptureSearch => {
    const out: CaptureSearch = {}
    if (typeof search.text === 'string' && search.text.trim() !== '') out.text = search.text
    if (typeof search.source === 'string' && search.source.trim() !== '') out.source = search.source
    return out
  },
  head: () => ({ meta: [{ title: 'Capture · Vire' }] }),
  component: CaptureRoute,
})

function CaptureRoute() {
  const { text, source } = Route.useSearch()
  return (
    <Page title="Capture" under="/">
      <CapturePanel initialText={text} initialSource={source} />
    </Page>
  )
}
