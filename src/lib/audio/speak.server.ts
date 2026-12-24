/**
 * From text to a recording (REQ-011, REQ-015, architecture.md section 8). The voices are tried in
 * order: Azure, or ElevenLabs when there is no Azure key, then Piper, then `say`, then the browser's.
 * A voice that fails falls through to the next. A cloud recording already on disk is used even when
 * its key is gone. Keys are read here and in no other place.
 */
import { dirname } from 'node:path'
import { localeOf, type SpeakInput, type SpeakView } from '~/lib/shared/audio'
import { audioDir, audioHash, hasRecording, isSound, saveRecording, type AudioExt } from './cache.server'
import {
  azureRecording,
  ELEVEN_VOICE,
  elevenRecording,
  isRegion,
  resolveAzureVoice,
  resolveElevenModel,
  type AzureFiVoice,
  type ElevenModel,
  type Fetch,
} from './cloud.server'
import { findPiper, PIPER_VOICE, piperRecording, sayRecording, sayVoice } from './local.server'
import { hasWords, speechText } from './text'

export type NewRecording = { hash: string; provider: string; voice: string; rate: number; bytes: number }

export type SpeakOptions = {
  env?: Record<string, string | undefined>
  fetch?: Fetch
  dir?: string
  /** `say`, at its fixed place unless a test says otherwise. */
  say?: string
  /** Preferred Azure Finnish neural voice (`fi-FI-NooraNeural`, `fi-FI-HarriNeural`, or `fi-FI-SelmaNeural`). */
  finnishVoice?: AzureFiVoice
  /** Preferred ElevenLabs TTS model (`eleven_flash_v2_5` or `eleven_v4`). */
  elevenLabsModel?: ElevenModel
  /** Called once for a new file. A failure is logged and changes nothing: the file is what counts. */
  onRecorded?: (recording: NewRecording) => Promise<void>
}

type Voice = {
  provider: string
  voice: string
  format: AudioExt
  /** Null when it cannot make a new recording now; a saved one is still played. */
  make: (() => Promise<Buffer>) | null
}

async function voicesFor({ lang, region: home }: SpeakInput, rate: number, text: string, dir: string, options: SpeakOptions): Promise<Voice[]> {
  const env = options.env ?? process.env
  const send = options.fetch ?? fetch
  const azureKey = env.AZURE_SPEECH_KEY?.trim()
  const region = env.AZURE_SPEECH_REGION?.trim().toLowerCase() ?? ''
  const elevenKey = env.ELEVENLABS_API_KEY?.trim()
  const locale = localeOf(lang, home)
  const azureVoice = resolveAzureVoice(locale, options.finnishVoice)
  const elevenModel = resolveElevenModel(options.elevenLabsModel)

  const voices: Voice[] = [
    {
      provider: 'azure',
      voice: azureVoice,
      format: 'mp3',
      make: azureKey && isRegion(region) ? () => azureRecording(send, azureKey, region, locale, rate, text, azureVoice) : null,
    },
    {
      provider: 'elevenlabs',
      voice: `${ELEVEN_VOICE}:${elevenModel}:${lang}`,
      format: 'mp3',
      make: elevenKey && !azureKey ? () => elevenRecording(send, elevenKey, lang, rate, text, elevenModel) : null,
    },
  ]
  if (lang === 'fi') {
    const piper = await findPiper(dirname(dir), env.PATH ?? '')
    voices.push({ provider: 'piper', voice: PIPER_VOICE, format: 'wav', make: piper ? () => piperRecording(piper, rate !== 1, text) : null })
  }
  const program = options.say ?? '/usr/bin/say'
  const name = await sayVoice(program, locale)
  if (name) voices.push({ provider: 'say', voice: name, format: 'm4a', make: () => sayRecording(program, name, rate !== 1, text) })
  return voices
}

/** Only the voice, the error's name and its code: a message could quote the text or a key. */
function log(provider: string, error: unknown) {
  const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown }
  const safe = (value: unknown) => (typeof value === 'string' && /^\w{1,64}$/.test(value) ? value : 'unknown')
  console.error(JSON.stringify({ fn: 'speak', provider, name: safe(name), code: safe(code) }))
}

const file = (hash: string, voice: string): SpeakView => ({ kind: 'file', url: `/audio/${hash}`, voice, slowBy: 1 })

async function produce(input: SpeakInput, text: string, dir: string, options: SpeakOptions): Promise<SpeakView> {
  const rate = input.rate === 'slow' ? 0.8 : 1
  for (const { provider, voice, format, make } of await voicesFor(input, rate, text, dir, options)) {
    const hash = audioHash({ provider, voice, rate, format, text })
    if (await hasRecording(dir, hash, format)) return file(hash, voice)
    if (!make) continue
    let bytes: number
    try {
      const data = await make()
      if (!isSound(data, format)) throw Object.assign(new Error('Not audio.'), { code: 'BAD_AUDIO' })
      await saveRecording(dir, hash, format, data)
      bytes = data.length
    } catch (error) {
      log(provider, error)
      continue
    }
    await options.onRecorded?.({ hash, provider, voice, rate, bytes }).catch((error: unknown) => log('record', error))
    return file(hash, voice)
  }
  return { kind: 'browser' }
}

/** Requests in progress, so that asking twice at once makes one recording. */
const pending = new Map<string, Promise<SpeakView>>()

/** Null when the text has nothing to say. */
export function speak(input: SpeakInput, options: SpeakOptions = {}): Promise<SpeakView | null> {
  const text = speechText(input.text)
  if (!hasWords(text)) return Promise.resolve(null)
  const dir = options.dir ?? audioDir()
  const key = JSON.stringify([dir, localeOf(input.lang, input.region), input.rate, options.finnishVoice ?? '', options.elevenLabsModel ?? '', text])
  let work = pending.get(key)
  if (!work) {
    work = produce(input, text, dir, options).finally(() => pending.delete(key))
    pending.set(key, work)
  }
  return work
}
