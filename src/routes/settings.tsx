import { createFileRoute } from '@tanstack/react-router'
import { SettingsScreen, type SettingsTab } from '~/components/settings/SettingsScreen'

const TABS = new Set<SettingsTab>(['study', 'memory', 'data', 'devices'])

export const Route = createFileRoute('/settings')({
  validateSearch: (search: Record<string, unknown>): { tab?: SettingsTab } =>
    typeof search.tab === 'string' && TABS.has(search.tab as SettingsTab) ? { tab: search.tab as SettingsTab } : {},
  head: () => ({ meta: [{ title: 'Settings · Vire' }] }),
  component: SettingsPage,
})

function SettingsPage() {
  const { tab } = Route.useSearch()
  return <SettingsScreen initialTab={tab} />
}
