/**
 * The recordings on disk (architecture.md section 8): `audio/<first two characters>/<hash>.<ext>`.
 * Every path here is built from a SHA-256 hash and a fixed extension, never from text.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { modeFromEnv, resolveDataDir } from '~/db/datadir.server'

export const AUDIO_TYPES = { m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' } as const
export type AudioExt = keyof typeof AUDIO_TYPES

export const MAX_BYTES = 10 * 1024 * 1024
/** Total on-disk cache budget for cached TTS recordings (REQ-6403). */
export const AUDIO_CACHE_MAX_BYTES = 250 * 1024 * 1024
const HASH = /^[0-9a-f]{64}$/

export const audioDir = (): string => join(resolveDataDir(modeFromEnv()), 'audio')

export function audioHash(parts: { provider: string; voice: string; rate: number; format: AudioExt; text: string }): string {
  const { provider, voice, rate, format, text } = parts
  return createHash('sha256').update(JSON.stringify([provider, voice, rate, format, text])).digest('hex')
}

const pathOf = (dir: string, hash: string, ext: AudioExt) => join(dir, hash.slice(0, 2), `${hash}.${ext}`)

/** An MP4 file is a chain of boxes. A cut-off file ends inside one, or lacks the index or the samples. */
function soundMp4(data: Buffer): boolean {
  if (data.toString('latin1', 4, 8) !== 'ftyp') return false
  const boxes = new Set<string>()
  let at = 0
  while (at + 8 <= data.length) {
    let size = data.readUInt32BE(at)
    if (size === 1 && at + 16 <= data.length) size = Number(data.readBigUInt64BE(at + 8))
    else if (size === 0) size = data.length - at
    if (size < 8) return false
    boxes.add(data.toString('latin1', at + 4, at + 8))
    at += size
  }
  return at === data.length && boxes.has('moov') && boxes.has('mdat')
}

export function isSound(data: Buffer, ext: AudioExt): boolean {
  if (data.length < 100 || data.length > MAX_BYTES) return false
  switch (ext) {
    case 'm4a':
      return soundMp4(data)
    case 'wav':
      return data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WAVE' && data.readUInt32LE(4) + 8 <= data.length
    case 'mp3':
      return data.toString('latin1', 0, 3) === 'ID3' || (data[0] === 0xff && ((data[1] ?? 0) & 0xe0) === 0xe0)
  }
}

async function readSound(path: string, ext: AudioExt): Promise<Buffer | null> {
  try {
    const info = await stat(path)
    if (!info.isFile() || info.size > MAX_BYTES) return null
    const data = await readFile(path)
    return isSound(data, ext) ? data : null
  } catch {
    return null
  }
}

export async function hasRecording(dir: string, hash: string, ext: AudioExt): Promise<boolean> {
  return (await readSound(pathOf(dir, hash, ext), ext)) !== null
}

/** The recording behind a hash from outside. Anything but 64 hexadecimal characters finds nothing. */
export async function findRecording(dir: string, hash: string): Promise<{ data: Buffer; type: string } | null> {
  if (!HASH.test(hash)) return null
  for (const ext of Object.keys(AUDIO_TYPES) as AudioExt[]) {
    const data = await readSound(pathOf(dir, hash, ext), ext)
    if (data) return { data, type: AUDIO_TYPES[ext] }
  }
  return null
}

/** Written under a temporary name and renamed, so that a half-written file never has the real one. */
export async function saveRecording(dir: string, hash: string, ext: AudioExt, data: Buffer): Promise<void> {
  const path = pathOf(dir, hash, ext)
  await mkdir(join(dir, hash.slice(0, 2)), { recursive: true })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, data)
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** Removes any cached audio file matching `hash` across supported extensions. */
export async function removeRecording(dir: string, hash: string): Promise<void> {
  if (!HASH.test(hash)) return
  for (const ext of Object.keys(AUDIO_TYPES) as AudioExt[]) {
    await rm(pathOf(dir, hash, ext), { force: true })
  }
}
