import { useState, type FormEvent } from 'react'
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
import { Check, CONTROL, TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { fieldsOf, readSettings } from './form'

export function SettingsScreen() {
  const { state, retry } = useLoad('settings', () => studyApi.getSettings())
  return (
    <PlayerProvider>
      <Page title="Settings">
        {state.status === 'loading' && <Skeleton />}
        {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
        {state.status === 'ready' && (
          <>
            <Form saved={state.data} />
            <Voices />
          </>
        )}
      </Page>
    </PlayerProvider>
  )
}

function Form({ saved }: { saved: Settings }) {
  const apply = useApplySettings()
  const [current, setCurrent] = useState(saved)
  const [fields, setFields] = useState(() => fieldsOf(saved))
  const [said, setSaid] = useState({ error: '', done: '' })
  const set = (part: Partial<typeof fields>) => {
    setFields((f) => ({ ...f, ...part }))
    setSaid({ error: '', done: '' })
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const read = readSettings(fields, current)
    if (!read.ok) return setSaid({ error: read.message, done: '' })
    const result = await call(() => studyApi.saveSettings({ data: read.data }))
    if (!result.ok) return setSaid({ error: `${result.error.message} Nothing was saved.`, done: '' })
    setCurrent(result.data)
    apply(result.data)
    setSaid({ error: '', done: 'Saved.' })
  }

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex max-w-measure flex-col gap-6">
      <label className="block type-ui">
        <span className="mb-1 block">Theme</span>
        <select className={`${CONTROL} min-h-target`} value={fields.theme} onChange={(e) => set({ theme: e.target.value })}>
          <option value="system">Follow the system</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      <fieldset className="grid grid-cols-2 gap-4">
        <legend className="mb-1 type-heading">New cards a day</legend>
        <TextField label="Finnish" inputMode="numeric" value={fields.newFi} onChange={(e) => set({ newFi: e.target.value })} />
        <TextField label="English" inputMode="numeric" value={fields.newEn} onChange={(e) => set({ newEn: e.target.value })} />
      </fieldset>
      <div>
        <Check label="Single-key shortcuts" help="Cmd or Ctrl shortcuts keep working when this is off." checked={fields.singleKeys} onChange={(e) => set({ singleKeys: e.target.checked })} />
        <Check label="Regional notes" help="Forms heard around Tampere, for listening only." checked={fields.regional} onChange={(e) => set({ regional: e.target.checked })} />
      </div>
      <div>
        <TextField
          label="Desired retention"
          help="The share of cards you want to remember when they come up, from 0.75 to 0.96."
          inputMode="decimal"
          value={fields.retention}
          onChange={(e) => set({ retention: e.target.value })}
        />
        {Number(fields.retention.replace(',', '.')) > 0.92 && <p className="mt-1 type-body">Above 0.92 the number of reviews grows quickly.</p>}
      </div>
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>
      <div className="flex flex-wrap items-center gap-4">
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
    <section aria-labelledby="voices" className="mt-12">
      <h2 id="voices" className="border-b border-border-strong pb-2 type-heading">
        Voices
      </h2>
      <ul>
        {SAMPLES.map(({ lang, name, text }) => (
          <li key={lang} data-say-scope className="flex flex-wrap items-center gap-x-4 border-b border-border py-2">
            <span className="type-ui">{name}</span>
            <span role="status" className="flex-1 type-data text-ink-muted">
              {voices[lang]}
            </span>
            <Button onClick={() => void check(lang, text)}>
              <span>
                Which voice<span className="sr-only"> for {name}</span>?
              </span>
            </Button>
            <PlayButtons text={text} lang={lang} name={`a sample in ${name}`} />
          </li>
        ))}
      </ul>
      <Heard />
    </section>
  )
}
