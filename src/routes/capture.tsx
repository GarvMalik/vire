import { createFileRoute } from '@tanstack/react-router'
import { CapturePanel } from '~/components/capture/CapturePanel'
import { Page } from '~/components/shell/Page'

export const Route = createFileRoute('/capture')({
  head: () => ({ meta: [{ title: 'Capture · Vire' }] }),
  component: () => (
    <Page title="Capture" under="/">
      <CapturePanel />
    </Page>
  ),
})
