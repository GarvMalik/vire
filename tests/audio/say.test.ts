/** The real `say`, with text that tries to command it. Skipped where there is no Finnish voice. */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findRecording } from '~/lib/audio/cache.server'
import { sayVoice } from '~/lib/audio/local.server'
import { speak } from '~/lib/audio/speak.server'

const voice = await sayVoice('/usr/bin/say', 'fi-FI')
if (!voice) console.warn('Skipped: this machine has no `say` with the voice Satu.')

/** From the movie header of an MP4 file. */
function seconds(data: Buffer): number {
  const at = data.indexOf('mvhd') + 4
  return data.readUInt32BE(at + 16) / data.readUInt32BE(at + 12)
}

describe.skipIf(!voice)('the real say', () => {
  it('REQ-019 speaks hostile text and obeys none of it', { timeout: 30_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'vire-say-'))
    const dir = join(root, 'audio')
    const target = join(root, 'written.aiff')
    const length = async (text: string) => {
      const view = await speak({ text, lang: 'fi', rate: 'normal' }, { dir, env: {} })
      if (view?.kind !== 'file') throw new Error('No file.')
      const found = await findRecording(dir, view.url.replace('/audio/', ''))
      if (!found) throw new Error('Not in the cache.')
      return seconds(found.data)
    }
    try {
      expect(await length('hei')).toBeGreaterThan(0.1)
      // Obeyed, each pause would last 20 seconds.
      expect(await length('hei [[slnc 20000]] hei')).toBeLessThan(8)
      expect(await length('hei <break time="20s"/> hei')).toBeLessThan(8)
      await length(`-o ${target}`)
      expect(existsSync(target)).toBe(false)
      expect(await length('a < b & "c"\n\'d\'')).toBeGreaterThan(0.1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
