import { useNavigate } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import type { Track } from '~/lib/shared/card'
import type { Settings } from '~/lib/shared/scheduling'
import { audioApi } from '../audio-client'
import { Heard, PlayButtons, PlayerProvider } from '../audio/Play'
import { call, REMOTE_TIMEOUT_MS } from '../call'
import { Page } from '../shell/Page'
import { useApplySettings } from '../shell/settings'
import { studyApi } from '../study-client'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Check, Select, TextField } from '../ui/Field'
import { Kbd } from '../ui/Kbd'
import { Skeleton } from '../ui/Loading'
import { Tabs, type TabItem } from '../ui/Tabs'
import { useLoad } from '../useLoad'
import { Backups } from './Backups'
import { Devices } from './Devices'
import { Exports } from './Exports'
import { fieldsOf, isSettingsDirty, readSettings, type SettingsFields } from './form'
import { Import } from './Import'
import { Profiles, ResetOptions } from './Profiles'
import { Retention } from './Retention'
import { Snapshots } from './Snapshots'
import { Weights } from './Weights'

export type SettingsTab = 'study' | 'memory' | 'data' | 'devices'

const TAB_ITEMS: readonly TabItem<SettingsTab>[] = [
  { id: 'study', label: 'Study' },
  { id: 'memory', label: 'Memory' },
  { id: 'data', label: 'Data & recovery' },
  { id: 'devices', label: 'Devices' },
]

function tabFromHash(hash: string): SettingsTab | null {
  switch (hash.replace(/^#/, '')) {
    case 'memory-settings':
      return 'memory'
    case 'profiles':
    case 'export':
    case 'import':
    case 'backups':
      return 'data'
    case 'devices':
      return 'devices'
    case 'study':
    case 'voices-section':
      return 'study'
    default:
      return null
  }
}

export function SettingsScreen({ initialTab }: { initialTab?: SettingsTab | undefined }) {
  const { state, retry } = useLoad('settings', () => studyApi.getSettings())
  return (
    <PlayerProvider>
      <Page title="Settings" under="/">
        {state.status === 'loading' && <Skeleton />}
        {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
        {state.status === 'ready' && <SettingsTabs initial={state.data} initialTab={initialTab} />}
      </Page>
    </PlayerProvider>
  )
}

function Section({ id, title, children, first = false }: { id: string; title: string; children: ReactNode; first?: boolean }) {
  return (
    <section aria-labelledby={id} className={first ? 'mt-8' : 'mt-12'}>
      <h2 id={id} tabIndex={-1} data-quiet-focus className="mb-4 border-b border-border-strong pb-2 type-heading">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Disclosure({ label, hint, defaultOpen = false, children }: { label: string; hint?: string; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  return (
    <div className="mt-8 border-t border-border pt-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-target w-full items-center justify-between gap-4 text-left type-ui text-ink pointer-fine:hover:text-fjord"
      >
        <span>
          <span className="block">{label}</span>
          {hint && <span className="block type-data text-ink-muted">{hint}</span>}
        </span>
        <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className={`shrink-0 text-ink-muted ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={panelId} className="mt-4">
          {children}
        </div>
      )}
    </div>
  )
}

function SettingsTabs({ initial, initialTab }: { initial: Settings; initialTab?: SettingsTab | undefined }) {
  const navigate = useNavigate()
  const apply = useApplySettings()
  const [saved, setSaved] = useState(initial)
  const [fields, setFields] = useState<SettingsFields>(() => fieldsOf(initial))
  const [said, setSaid] = useState({ error: '', done: '' })
  const [saving, setSaving] = useState(false)
  /** Goes up after an import or profile change, which can bring settings and makes a backup. */
  const [imports, setImports] = useState(0)

  const hashTab = typeof window !== 'undefined' ? tabFromHash(window.location.hash) : null
  const activeTab: SettingsTab = initialTab ?? hashTab ?? 'study'

  const selectTab = (next: SettingsTab) => {
    void navigate({ to: '/settings', search: next === 'study' ? {} : { tab: next }, replace: true, resetScroll: false })
  }

  const dirty = isSettingsDirty(fields, saved)

  const set = (part: Partial<SettingsFields>) => {
    setFields((f) => ({ ...f, ...part }))
    setSaid({ error: '', done: '' })
  }

  const discard = () => {
    setFields(fieldsOf(saved))
    setSaid({ error: '', done: 'Changes discarded.' })
  }

  const save = useCallback(async () => {
    if (saving) return
    const read = readSettings(fields, saved)
    if (!read.ok) return setSaid({ error: read.message, done: '' })
    setSaving(true)
    const result = await call(() => studyApi.saveSettings({ data: read.data }))
    setSaving(false)
    if (!result.ok) return setSaid({ error: `${result.error.message} Nothing was saved.`, done: '' })
    setSaved(result.data)
    setFields(fieldsOf(result.data))
    apply(result.data)
    setSaid({ error: '', done: 'Saved.' })
  }, [apply, fields, saved, saving])

  // Cmd/Ctrl+S saves pending study and voice preferences on the Study tab (DESIGN.md 7, REQ-6504, R8.3.1).
  useEffect(() => {
    if (activeTab !== 'study') return
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [activeTab, save])

  const imported = async () => {
    const result = await call(() => studyApi.getSettings())
    if (result.ok) {
      setSaved(result.data)
      setFields(fieldsOf(result.data))
      apply(result.data)
    }
    setImports((n) => n + 1)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void save()
  }

  return (
    <>
      <Tabs
        label="Settings sections"
        items={TAB_ITEMS}
        active={activeTab}
        onChange={selectTab}
        panelId={(id) => `panel-${id}`}
      />

      {activeTab === 'study' && (
        <div role="tabpanel" id="panel-study" aria-labelledby="tab-study">
          <Section id="study" title="Study" first>
            <form id="settings-form" onSubmit={handleSubmit} noValidate className="flex max-w-measure flex-col gap-6">
              <div>
                <label htmlFor="theme" className="mb-1 block type-ui">
                  Theme
                </label>
                <Select id="theme" value={fields.theme} onChange={(e) => set({ theme: e.target.value })}>
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </Select>
              </div>
              <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <legend className="mb-1 type-ui">New cards a day</legend>
                <TextField label="Finnish" inputMode="numeric" value={fields.newFi} onChange={(e) => set({ newFi: e.target.value })} />
                <TextField label="Decks" inputMode="numeric" value={fields.newEn} onChange={(e) => set({ newEn: e.target.value })} />
              </fieldset>
              <TextField
                label="Maximum interval (days)"
                help="Longest scheduled wait between reviews, from 30 to 36500 days. Applies to future reviews only."
                inputMode="numeric"
                value={fields.maximumIntervalDays}
                onChange={(e) => set({ maximumIntervalDays: e.target.value })}
              />
              <div>
                <Check label="Single-key shortcuts" help="Cmd or Ctrl shortcuts keep working when this is off." checked={fields.singleKeys} onChange={(e) => set({ singleKeys: e.target.checked })} />
                <Check label="Regional notes" help="Forms heard around Tampere, for listening only." checked={fields.regional} onChange={(e) => set({ regional: e.target.checked })} />
                <Check
                  label="Introduce new items before testing"
                  help="Show unseen items in short waves of 3 to 4 before interleaving them into your quiz."
                  checked={fields.introduceBeforeTest}
                  onChange={(e) => set({ introduceBeforeTest: e.target.checked })}
                />
                <Check
                  label="Mix new cards across started packs"
                  help="Take new cards in turn from each started pack instead of finishing one pack first."
                  checked={fields.mixNewPacks}
                  onChange={(e) => set({ mixNewPacks: e.target.checked })}
                />
              </div>
              <Disclosure
                label="Exam readiness (optional)"
                hint="Set a target date for steady daily new-card pacing with a 14-day review buffer."
                defaultOpen={fields.examDate !== ''}
              >
                <div className="flex flex-col gap-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <TextField
                      label="Target exam date"
                      type="date"
                      value={fields.examDate}
                      onChange={(e) => set({ examDate: e.target.value })}
                    />
                    <div>
                      <label htmlFor="exam-scope" className="mb-1 block type-ui">
                        Exam scope
                      </label>
                      <Select
                        id="exam-scope"
                        value={fields.examScope}
                        onChange={(e) => set({ examScope: e.target.value as SettingsFields['examScope'] })}
                      >
                        <option value="started">Started chapters and decks</option>
                        <option value="a1-b1">Finnish A1 to B1</option>
                        <option value="all-fi">All Finnish chapters and packs</option>
                      </Select>
                    </div>
                  </div>
                  <TextField
                    label="Exam label"
                    help="Shown quietly on Memory alongside projected recall."
                    value={fields.examLabel}
                    onChange={(e) => set({ examLabel: e.target.value })}
                  />
                  {fields.examDate !== '' && (
                    <div>
                      <Button type="button" onClick={() => set({ examDate: '', examLabel: '' })}>
                        Clear exam target
                      </Button>
                    </div>
                  )}
                </div>
              </Disclosure>
            </form>
          </Section>

          <Voices fields={fields} onChange={set} />

          <div
            role="region"
            aria-label="Save settings"
            className={
              dirty
                ? 'sticky bottom-16 z-10 mt-8 -mx-5 border-t border-border-strong bg-elevated px-5 py-3 shadow-layer lg:bottom-0 lg:mx-0 lg:rounded-sm lg:border'
                : 'mt-8 max-w-measure border-t border-border pt-4'
            }
          >
            {said.error && (
              <p role="alert" className="mb-2 type-body text-terracotta">
                {said.error}
              </p>
            )}
            <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button type="submit" form="settings-form" variant="primary" aria-disabled={saving}>
                  Save settings
                </Button>
                {dirty && (
                  <Button type="button" onClick={discard}>
                    Discard
                  </Button>
                )}
                <span className="hidden type-hint text-ink-subtle sm:inline">
                  <Kbd>Cmd/Ctrl+S</Kbd>
                </span>
              </div>
              <p role="status" className="type-data text-ink-muted">
                {dirty ? 'Unsaved study or voice changes.' : said.done}
              </p>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'memory' && (
        <div role="tabpanel" id="panel-memory" aria-labelledby="tab-memory">
          <Section id="memory-settings" title="Memory settings" first>
            <Retention
              key={imports}
              saved={saved}
              onSaved={(next) => {
                setSaved(next)
                setFields((prev) => ({ ...prev, maximumIntervalDays: String(next.maximumIntervalDays) }))
              }}
            />
            <Weights key={`weights ${imports}`} />
          </Section>
        </div>
      )}

      {activeTab === 'data' && (
        <div role="tabpanel" id="panel-data" aria-labelledby="tab-data">
          <Section id="profiles" title="Profiles" first>
            <Profiles onChanged={() => void imported()} showResets={false} />
          </Section>

          <Section id="backups" title="Snapshots & backups">
            <Snapshots version={imports} />
            <Disclosure label="Older file backups (legacy)" hint="Automatic daily and pre-change database copies.">
              <Backups version={imports} />
            </Disclosure>
          </Section>

          <Section id="export" title="Export">
            <Exports />
          </Section>

          <Section id="import" title="Import">
            <Import onImported={() => void imported()} />
          </Section>

          <Disclosure label="Reset options" hint="Start a new study epoch or reset to a clean seed. A safety snapshot is taken first.">
            <ResetOptions onChanged={() => void imported()} />
          </Disclosure>
        </div>
      )}

      {activeTab === 'devices' && (
        <div role="tabpanel" id="panel-devices" aria-labelledby="tab-devices">
          <Section id="devices" title="Other devices" first>
            <Devices />
          </Section>
        </div>
      )}
    </>
  )
}

const SAMPLES: { lang: Track; name: string; text: string }[] = [
  { lang: 'fi', name: 'Finnish', text: 'Hyvää huomenta.' },
  { lang: 'en', name: 'English', text: 'Good morning.' },
]

/** Which voice speaks, plus cloud voice preferences when Azure or ElevenLabs keys are configured. */
function Voices({ fields, onChange }: { fields: SettingsFields; onChange: (part: Partial<SettingsFields>) => void }) {
  const [voices, setVoices] = useState<Partial<Record<Track, string>>>({})
  const check = async (lang: Track, text: string) => {
    const result = await call(() => audioApi.speak({ data: { text, lang, rate: 'normal' } }), { timeoutMs: REMOTE_TIMEOUT_MS })
    const voice = !result.ok ? result.error.message : result.data.kind === 'file' ? result.data.voice : 'The browser’s own voice'
    setVoices((v) => ({ ...v, [lang]: voice }))
  }
  return (
    <section aria-labelledby="voices-section" className="mt-12">
      <h2 id="voices-section" tabIndex={-1} data-quiet-focus className="border-b border-border-strong pb-2 type-heading">
        Voices
      </h2>
      <div className="my-4 grid max-w-measure grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="finnish-voice" className="mb-1 block type-ui">
            Azure Finnish voice
          </label>
          <Select id="finnish-voice" value={fields.finnishVoice} onChange={(e) => onChange({ finnishVoice: e.target.value })}>
            <option value="fi-FI-NooraNeural">Noora</option>
            <option value="fi-FI-HarriNeural">Harri</option>
            <option value="fi-FI-SelmaNeural">Selma</option>
          </Select>
          <p className="mt-1 type-data text-ink-muted">Used when an Azure Speech key is configured; local fallback stays automatic.</p>
        </div>
        <div>
          <label htmlFor="eleven-model" className="mb-1 block type-ui">
            ElevenLabs model
          </label>
          <Select id="eleven-model" value={fields.elevenLabsModel} onChange={(e) => onChange({ elevenLabsModel: e.target.value })}>
            <option value="eleven_flash_v2_5">Flash v2.5</option>
            <option value="eleven_v4">Eleven v4</option>
          </Select>
          <p className="mt-1 type-data text-ink-muted">Used when an ElevenLabs key is configured without Azure.</p>
        </div>
      </div>
      <ul>
        {SAMPLES.map(({ lang, name, text }) => (
          <li key={lang} data-say-scope className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="min-w-0">
              <span className="block type-ui">{name}</span>
              <span role="status" className="block type-data text-ink-muted">
                {voices[lang]}
              </span>
            </span>
            <span className="flex gap-4">
              <Button onClick={() => void check(lang, text)}>
                <span>
                  Which voice<span className="sr-only"> for {name}</span>?
                </span>
              </Button>
              <PlayButtons text={text} lang={lang} name={`a sample in ${name}`} />
            </span>
          </li>
        ))}
      </ul>
      <Heard />
    </section>
  )
}
