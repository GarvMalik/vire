/** Azure and ElevenLabs. Keys go in a header to the one host, and nowhere else. */
import { MAX_BYTES } from './cache.server'
import { escapeXml } from './text'

export type Fetch = typeof fetch
type Lang = 'fi' | 'en'

const LIMIT_MS = 10_000

export const AZURE_VOICES: Record<Lang, { name: string; locale: string }> = {
  fi: { name: 'fi-FI-NooraNeural', locale: 'fi-FI' },
  en: { name: 'en-GB-SoniaNeural', locale: 'en-GB' },
}
/** A premade voice used in ElevenLabs' own API examples. It speaks both languages with this model. */
export const ELEVEN_VOICE = 'JBFqnCBsd6RMkjVDRZzb'
export const ELEVEN_MODEL = 'eleven_flash_v2_5'

/** The region becomes part of a host name, so nothing but letters and digits may be in it. */
export const isRegion = (region: string): boolean => /^[a-z0-9]{2,40}$/.test(region)

async function audioFrom(send: Fetch, url: string, init: RequestInit): Promise<Buffer> {
  // A redirect would carry the key to another address.
  const response = await send(url, { ...init, method: 'POST', redirect: 'error', signal: AbortSignal.timeout(LIMIT_MS) })
  const failed = (code: string) => Object.assign(new Error('The voice service did not answer with audio.'), { code })
  if (!response.ok) throw failed(`HTTP_${response.status}`)
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw failed('VOICE_FAILED')
  return Buffer.from(await response.arrayBuffer())
}

export function azureRecording(send: Fetch, key: string, region: string, lang: Lang, rate: number, text: string): Promise<Buffer> {
  const { name, locale } = AZURE_VOICES[lang]
  const said = rate === 1 ? escapeXml(text) : `<prosody rate="${rate}">${escapeXml(text)}</prosody>`
  return audioFrom(send, `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
      'User-Agent': 'speech-client',
    },
    body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}"><voice name="${name}">${said}</voice></speak>`,
  })
}

export function elevenRecording(send: Fetch, key: string, lang: Lang, rate: number, text: string): Promise<Buffer> {
  return audioFrom(send, `https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE}?output_format=mp3_44100_128`, {
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: ELEVEN_MODEL,
      language_code: lang,
      ...(rate === 1 ? {} : { voice_settings: { speed: rate } }),
    }),
  })
}
