/**
 * Voices on this Mac: Piper and `say`. Each runs with a fixed argument list and no shell, takes the text
 * through standard input only, and has a time limit (architecture.md section 8).
 */
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { MAX_BYTES } from './cache.server'
import type { Locale } from './cloud.server'

const LIMIT_MS = 30_000

/** What a voice program may know of the environment. It has no use for the API keys in the rest. */
const PASSED = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', '__CF_USER_TEXT_ENCODING']
const environment = () => Object.fromEntries(PASSED.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]]])))

/** Standard output as text. `input` goes to standard input and nowhere else. */
function run(program: string, args: readonly string[], input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { shell: false, env: environment(), stdio: ['pipe', 'pipe', 'ignore'], timeout: LIMIT_MS, killSignal: 'SIGKILL' })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (output.length < 200_000) output += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve(output) : reject(Object.assign(new Error('The voice program failed.'), { code: 'VOICE_FAILED' }))))
    // A program that exits early closes the pipe; `close` reports that.
    child.stdin.on('error', () => {})
    child.stdin.end(input, 'utf8')
  })
}

/** Runs a program that writes its recording to a file in a folder of its own. */
async function record(program: string, name: string, args: (file: string) => string[], text: string): Promise<Buffer> {
  const folder = await mkdtemp(join(tmpdir(), 'vire-voice-'))
  try {
    const file = join(folder, name)
    await run(program, args(file), text)
    if ((await stat(file)).size > MAX_BYTES) throw Object.assign(new Error('The recording is too long.'), { code: 'VOICE_FAILED' })
    return await readFile(file)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** Words a minute for "slow". Measured: 0.83 of the default speed for Satu and for Daniel, whose rates move in steps. */
const SLOW_WPM = '90'

export function sayRecording(program: string, voice: string, slow: boolean, text: string): Promise<Buffer> {
  return record(program, 'say.m4a', (file) => ['-v', voice, ...(slow ? ['-r', SLOW_WPM] : []), '-o', file, '-f', '-'], text)
}

/** Only these names are ever passed to `say`. */
const SAY_VOICES = [
  ['Satu', 'fi-FI'],
  ['Daniel', 'en-GB'],
  ['Kate', 'en-GB'],
  ['Serena', 'en-GB'],
  ['Samantha', 'en-US'],
  ['Alex', 'en-US'],
  ['Karen', 'en-AU'],
] as const

const listings = new Map<string, Promise<string>>()

/** The first installed voice of the accent, else one of another accent of the same language, or null, also when there is no `say`. */
export async function sayVoice(program: string, locale: Locale): Promise<string | null> {
  let listing = listings.get(program)
  if (!listing) listings.set(program, (listing = run(program, ['-v', '?'], '')))
  const lines = await listing.catch(() => {
    listings.delete(program)
    return ''
  })
  const installed = SAY_VOICES.filter(([name, own]) => new RegExp(`^${name}(?: \\(.*\\))?\\s+${own.replace('-', '_')}\\s`, 'm').test(lines))
  return (installed.find(([, own]) => own === locale) ?? installed.find(([, own]) => own.slice(0, 2) === locale.slice(0, 2)))?.[0] ?? null
}

export const PIPER_VOICE = 'fi_FI-harri-medium'

const usable = (path: string, mode: number) =>
  access(path, mode).then(
    () => true,
    () => false,
  )

/**
 * Piper, if both halves are installed: the program on PATH (or in `<data dir>/piper/venv`), and the
 * voice and its settings in `<data dir>/piper`.
 */
export async function findPiper(dataDir: string, path: string): Promise<{ program: string; model: string } | null> {
  const model = join(dataDir, 'piper', `${PIPER_VOICE}.onnx`)
  if (!(await usable(model, constants.R_OK)) || !(await usable(`${model}.json`, constants.R_OK))) return null
  const folders = [...path.split(delimiter).filter((folder) => isAbsolute(folder)), join(dataDir, 'piper', 'venv', 'bin')]
  for (const folder of folders) {
    const program = join(folder, 'piper')
    if (await usable(program, constants.X_OK)) return { program, model }
  }
  return null
}

/** Flags as in piper1-gpl `piper_tts/__main__.py`: a longer phoneme length is slower speech. */
export function piperRecording(piper: { program: string; model: string }, slow: boolean, text: string): Promise<Buffer> {
  return record(piper.program, 'piper.wav', (file) => ['-m', piper.model, '-f', file, ...(slow ? ['--length-scale', '1.25'] : [])], text)
}
