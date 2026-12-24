import { useState, type FormEvent, type ReactNode } from 'react'
import type { Track } from '~/lib/shared/card'
import type { Settings } from '~/lib/shared/scheduling'
import { audioApi } from '../audio-client'
import { Heard, PlayButtons, PlayerProvider } from '../audio/Play'
import { call } from '../call'
import { Page } from '../shell/Page'
import { useApplySettings } from '../shell/settings'
import { studyApi } from '../study-client'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Check, Select, TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { Backups } from './Backups'
import { Devices } from './Devices'
import { Exports } from './Exports'
import { fieldsOf, readSettings } from './form'
import { Import } from './Import'
import { Profiles } from './Profiles'
import { Retention } from './Retention'
import { Snapshots } from './Snapshots'
import { Weights } from './Weights'

export function SettingsScreen() {
  const { state, retry } = useLoad('settings', () => studyApi.getSettings())
  return (
    <PlayerProvider>
      <Page title="Settings" under="/">
        {state.status === 'loading' && <Skeleton />}
        {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
        {state.status === 'ready' && <Sections initial={state.data} />}
      </Page>
    </PlayerProvider>
  )
}

const SECTIONS = [
  ['study', 'Study'],
  ['memory-settings', 'Memory settings'],
  ['voices-section', 'Voices'],
  ['profiles', 'Profiles'],
  ['export', 'Export'],
  ['import', 'Import'],
  ['backups', 'Backups'],
  ['devices', 'Other devices'],
] as const

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <h2 id={id} tabIndex={-1} data-quiet-focus className="mb-4 border-b border-border-strong pb-2 type-heading">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Sections({ initial }: { initial: Settings }) {
  const apply = useApplySettings()
  const [saved, setSaved] = useState(initial)
  /** Goes up after an import, which can bring settings and makes a backup. */
  const [imports, setImports] = useState(0)

  const imported = async () => {
    const result = await call(() => studyApi.getSettings())
    if (result.ok) {
      setSaved(result.data)
      apply(result.data)
    }
    setImports((n) => n + 1)
  }

  return (
    <>
      <nav aria-label="Settings sections">
        <ul className="flex flex-wrap gap-x-5">
          {SECTIONS.map(([id, title]) => (
            <li key={id}>
              <a href={`#${id}`} className="inline-flex min-h-target items-center type-ui underline underline-offset-4">
                {title}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <Section id="study" title="Study">
        <Form key={imports} saved={saved} onSaved={setSaved} />
      </Section>
      <Section id="memory-settings" title="Memory settings">
        <Retention key={imports} saved={saved} onSaved={setSaved} />
        <Weights key={`weights ${imports}`} />
      </Section>
      <Voices />
      <Section id="profiles" title="Profiles">
        <Profiles onChanged={() => setImports((n) => n + 1)} />
      </Section>
      <Section id="export" title="Export">
        <Exports />
      </Section>
      <Section id="import" title="Import">
        <Import onImported={() => void imported()} />
      </Section>
      <Section id="backups" title="Backups">
        <Snapshots version={imports} />
        <Backups version={imports} />
      </Section>
      <Section id="devices" title="Other devices">
        <Devices />
      </Section>
    </>
  )
}

function Form({ saved, onSaved }: { saved: Settings; onSaved: (settings: Settings) => void }) {
  const apply = useApplySettings()
  const [fields, setFields] = useState(() => fieldsOf(saved))
  const [said, setSaid] = useState({ error: '', done: '' })
  const set = (part: Partial<typeof fields>) => {
    setFields((f) => ({ ...f, ...part }))
    setSaid({ error: '', done: '' })
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const read = readSettings(fields, saved)
    if (!read.ok) return setSaid({ error: read.message, done: '' })
    const result = await call(() => studyApi.saveSettings({ data: read.data }))
    if (!result.ok) return setSaid({ error: `${result.error.message} Nothing was saved.`, done: '' })
    onSaved(result.data)
    apply(result.data)
    setSaid({ error: '', done: 'Saved.' })
  }

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex max-w-measure flex-col gap-6">
      <div>
        <label htmlFor="theme" className="mb-1 block type-ui">
          Theme
        </label>
        <Select id="theme" value={fields.theme} onChange={(e) => set({ theme: e.target.value })}>
          <option value="system">Follow the system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </Select>
      </div>
      <fieldset className="grid grid-cols-2 gap-4">
        <legend className="mb-1 type-ui">New cards a day</legend>
        <TextField label="Finnish" inputMode="numeric" value={fields.newFi} onChange={(e) => set({ newFi: e.target.value })} />
        <TextField label="Decks" inputMode="numeric" value={fields.newEn} onChange={(e) => set({ newEn: e.target.value })} />
      </fieldset>
      <div>
        <Check label="Single-key shortcuts" help="Cmd or Ctrl shortcuts keep working when this is off." checked={fields.singleKeys} onChange={(e) => set({ singleKeys: e.target.checked })} />
        <Check label="Regional notes" help="Forms heard around Tampere, for listening only." checked={fields.regional} onChange={(e) => set({ regional: e.target.checked })} />
      </div>
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button type="submit" variant="primary">
          Save settings
        </Button>
        <p role="status" className="type-data text-ink-muted">
          {said.done}
        </p>
      </div>
    </form>
  )
}

const SAMPLES: { lang: Track; name: string; text: string }[] = [
  { lang: 'fi', name: 'Finnish', text: 'Hyvää huomenta.' },
  { lang: 'en', name: 'English', text: 'Good morning.' },
]

/** Which voice speaks. Asking makes the sample with the voice that would be used. */
function Voices() {
  const [voices, setVoices] = useState<Partial<Record<Track, string>>>({})
  const check = async (lang: Track, text: string) => {
    const result = await call(() => audioApi.speak({ data: { text, lang, rate: 'normal' } }))
    const voice = !result.ok ? result.error.message : result.data.kind === 'file' ? result.data.voice : 'The browser’s own voice'
    setVoices((v) => ({ ...v, [lang]: voice }))
  }
  return (
    <section aria-labelledby="voices-section" className="mt-12">
      <h2 id="voices-section" tabIndex={-1} data-quiet-focus className="border-b border-border-strong pb-2 type-heading">
        Voices
      </h2>
      <ul>
        {SAMPLES.map(({ lang, name, text }) => (
          <li key={lang} data-say-scope className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 border-b border-border py-3">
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
