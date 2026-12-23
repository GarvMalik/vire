import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { speak, type SpeakOptions } from '~/lib/audio/speak.server'
import { escapeXml, speechText } from '~/lib/audio/text'
import type { SpeakInput, SpeakView } from '~/lib/shared/audio'
import { fakeProgram, m4a, mp3, wav } from './helpers'

let root: string
let dir: string
let say: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vire-audio-'))
  dir = join(root, 'audio')
  say = fakeProgram(root, 'say', m4a)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const hei: SpeakInput = { text: 'hei', lang: 'fi', rate: 'normal' }
const AZURE = { AZURE_SPEECH_KEY: 'dummy-azure-key', AZURE_SPEECH_REGION: 'northeurope' }
const ELEVEN = { ELEVENLABS_API_KEY: 'dummy-eleven-key' }
const answer = (body: Buffer = mp3, status = 200) => vi.fn<typeof fetch>(() => Promise.resolve(new Response(new Uint8Array(body), { status })))
const offline = () => vi.fn<typeof fetch>(() => Promise.reject(new TypeError('fetch failed')))
/** No keys and no network unless a test says so. */
const options = (more: SpeakOptions = {}): SpeakOptions => ({ dir, say, env: {}, fetch: offline(), ...more })

const fileOf = (view: SpeakView | null) => {
  if (view?.kind !== 'file') throw new Error('No file.')
  const hash = view.url.replace('/audio/', '')
  expect(hash).toMatch(/^[0-9a-f]{64}$/)
  const folder = join(dir, hash.slice(0, 2))
  const name = readdirSync(folder).find((entry) => entry.startsWith(hash))
  return { ...view, hash, path: join(folder, name ?? '') }
}
const made = () => (existsSync(join(root, 'args')) ? readFileSync(join(root, 'args'), 'utf8').trim().split('\n') : [])

describe('speech', () => {
  it('REQ-015 without keys or network records with say, once, and then plays the saved file', async () => {
    const send = offline()
    const first = fileOf(await speak(hei, options({ fetch: send })))
    expect(first).toMatchObject({ voice: 'Satu', slowBy: 1 })
    expect(first.path).toMatch(/\.m4a$/)
    expect(fileOf(await speak(hei, options())).hash).toBe(first.hash)
    expect(made()).toHaveLength(1)
    expect(send).not.toHaveBeenCalled()
  })

  it('REQ-011 makes a separate slow recording, and hashes voice, rate and text', async () => {
    const normal = fileOf(await speak(hei, options()))
    const slow = fileOf(await speak({ ...hei, rate: 'slow' }, options()))
    const other = fileOf(await speak({ ...hei, text: 'moi' }, options()))
    expect(new Set([normal.hash, slow.hash, other.hash]).size).toBe(3)
    expect(made()[0]).not.toContain('-r ')
    expect(made()[1]).toContain('-v Satu -r 90 -o ')
  })

  it('REQ-019 passes the text on standard input only, without embedded commands', async () => {
    await speak({ ...hei, text: '-o /tmp/x [[slnc 5000]] <break time="20s"/>\n\\hei' }, options())
    expect(made()[0]).toMatch(/^-v Satu -o \S+ -f -$/)
    const spoken = readFileSync(join(root, 'stdin'), 'utf8')
    expect(spoken).not.toMatch(/[[\]<>\\\n]/)
    expect(spoken).toContain('-o /tmp/x')
  })

  it('REQ-011 cleans text and escapes XML', () => {
    expect(speechText(' a\u00adb\t\u0000c [[rate 1]] ')).toBe('ab c rate 1')
    expect(escapeXml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&apos;')
  })

  it('REQ-011 returns null for text with nothing to say', async () => {
    expect(await speak({ ...hei, text: '[[ ]] <>' }, options())).toBeNull()
  })

  it('REQ-015 makes one recording for requests at the same time', async () => {
    const send = answer()
    const views = await Promise.all(Array.from({ length: 5 }, () => speak(hei, options({ env: AZURE, fetch: send }))))
    expect(send).toHaveBeenCalledTimes(1)
    expect(new Set(views.map((view) => fileOf(view).hash)).size).toBe(1)
    expect(readdirSync(join(dir, fileOf(views[0] ?? null).hash.slice(0, 2)))).toHaveLength(1)
  })

  it.each([
    ['empty', (path: string) => truncateSync(path, 0)],
    ['cut off', (path: string) => truncateSync(path, m4a.length - 10)],
    ['not audio', (path: string) => writeFileSync(path, Buffer.alloc(500, 7))],
  ])('REQ-015 makes a %s file again', async (_, damage) => {
    const first = fileOf(await speak(hei, options()))
    damage(first.path)
    const again = fileOf(await speak(hei, options()))
    expect(readFileSync(again.path)).toEqual(m4a)
    expect(made()).toHaveLength(2)
  })

  it('REQ-015 answers "browser" when there is no voice at all', async () => {
    expect(await speak(hei, options({ say: join(root, 'missing') }))).toEqual({ kind: 'browser' })
  })

  it('REQ-011 sends Azure escaped SSML with the key in a header, slow by prosody rate', async () => {
    const send = answer()
    const view = fileOf(await speak({ text: 'me & "te"', lang: 'fi', rate: 'slow' }, options({ env: AZURE, fetch: send })))
    expect(view.voice).toBe('fi-FI-NooraNeural')
    const [url, init] = send.mock.calls[0] ?? []
    expect(url).toBe('https://northeurope.tts.speech.microsoft.com/cognitiveservices/v1')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { 'Ocp-Apim-Subscription-Key': 'dummy-azure-key' } })
    expect(init?.body).toContain('<prosody rate="0.8">me &amp; &quot;te&quot;</prosody>')
    expect(JSON.stringify(view)).not.toContain('dummy-azure-key')
  })

  it('does not build a host name from a strange region', async () => {
    const send = answer()
    const env = { AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'evil.example/x?' }
    expect(fileOf(await speak(hei, options({ env, fetch: send }))).voice).toBe('Satu')
    expect(send).not.toHaveBeenCalled()
  })

  it('REQ-011 uses ElevenLabs only when Azure has no key, with JSON', async () => {
    const send = answer()
    const view = fileOf(await speak({ ...hei, rate: 'slow' }, options({ env: ELEVEN, fetch: send })))
    expect(view.path).toMatch(/\.mp3$/)
    const [url, init] = send.mock.calls[0] ?? []
    expect(url).toContain('https://api.elevenlabs.io/v1/text-to-speech/')
    expect(JSON.parse(init?.body as string)).toEqual({ text: 'hei', model_id: 'eleven_flash_v2_5', language_code: 'fi', voice_settings: { speed: 0.8 } })

    const both = answer(mp3, 500)
    await speak({ ...hei, text: 'moi' }, options({ env: { ...AZURE, ...ELEVEN }, fetch: both }))
    expect(both).toHaveBeenCalledTimes(1)
    expect(both.mock.calls[0]?.[0]).toContain('microsoft.com')
  })

  it.each([
    ['refuses', answer(mp3, 401)],
    ['cannot be reached', offline()],
    ['answers with something else', answer(Buffer.alloc(500, 60))],
  ])('REQ-015 falls through when a cloud voice %s, and logs no text or key', async (_, send) => {
    const view = fileOf(await speak({ ...hei, text: 'salainen lause' }, options({ env: AZURE, fetch: send })))
    expect(view.voice).toBe('Satu')
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls)
    expect(logged).toContain('azure')
    expect(logged).not.toMatch(/salainen|dummy-azure-key/)
  })

  it('REQ-015 plays a saved cloud recording after the key and network are gone', async () => {
    const cloud = fileOf(await speak(hei, options({ env: AZURE, fetch: answer() })))
    expect(fileOf(await speak(hei, options())).hash).toBe(cloud.hash)
    expect(made()).toHaveLength(0)
  })

  it('REQ-011 uses Piper when both its program and its voice are there, for Finnish only', async () => {
    const piper = join(root, 'piper', 'venv', 'bin')
    mkdirSync(piper, { recursive: true })
    fakeProgram(piper, 'piper', wav)
    expect(fileOf(await speak(hei, options())).voice).toBe('Satu')
    writeFileSync(join(root, 'piper', 'fi_FI-harri-medium.onnx'), 'model')
    writeFileSync(join(root, 'piper', 'fi_FI-harri-medium.onnx.json'), '{}')
    const view = fileOf(await speak({ ...hei, text: '-h', rate: 'slow' }, options()))
    expect(view).toMatchObject({ voice: 'fi_FI-harri-medium' })
    expect(view.path).toMatch(/\.wav$/)
    expect(readFileSync(join(piper, 'args'), 'utf8')).toMatch(/^-m \S+harri-medium\.onnx -f \S+ --length-scale 1\.25\n$/)
    expect(readFileSync(join(piper, 'stdin'), 'utf8')).toBe('-h')
    expect(fileOf(await speak({ ...hei, lang: 'en' }, options())).voice).toBe('Daniel')
  })

  it('REQ-019 hands no key to a voice program', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'dummy-key-for-a-voice')
    vi.stubEnv('AZURE_SPEECH_KEY', 'dummy-key-for-a-voice')
    writeFileSync(say, readFileSync(say, 'utf8').replace('#!/bin/sh\n', `#!/bin/sh\n/usr/bin/env >> '${root}/environment'\n`))
    fileOf(await speak(hei, options()))
    vi.unstubAllEnvs()
    const seen = readFileSync(join(root, 'environment'), 'utf8')
    expect(seen).toMatch(/^PATH=/m)
    expect(seen).not.toMatch(/KEY|dummy/)
  })

  it('REQ-015 reports each new file once, and plays it even if the report fails', async () => {
    const onRecorded = vi.fn(() => Promise.reject(new Error('database')))
    const first = fileOf(await speak(hei, options({ onRecorded })))
    fileOf(await speak(hei, options({ onRecorded })))
    expect(onRecorded.mock.calls).toEqual([[{ hash: first.hash, provider: 'say', voice: 'Satu', rate: 1, bytes: m4a.length }]])
  })
})
