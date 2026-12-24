import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pruneAudioAssets, recordAudio } from '~/db/capture-service.server'
import { speak as record } from '~/lib/audio/speak.server'
import { speak } from '~/server/audio-handlers.server'
import { closeDb } from '~/server/db.server'

vi.mock('~/lib/audio/speak.server', () => ({ speak: vi.fn() }))
vi.mock('~/db/capture-service.server', () => ({ recordAudio: vi.fn(), pruneAudioAssets: vi.fn() }))

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-speak-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  await closeDb()
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const data = { text: 'hei', lang: 'fi' as const, rate: 'normal' as const }
const made = { hash: 'a'.repeat(64), provider: 'say', voice: 'Satu', rate: 1, bytes: 9 }

describe('speak server function', () => {
  it('REQ-011 validates, speaks and records the asset', async () => {
    vi.mocked(record).mockImplementation(async (_, options) => {
      await options?.onRecorded?.(made)
      return { kind: 'browser' }
    })
    expect(await speak({ data })).toEqual({ ok: true, data: { kind: 'browser' } })
    expect(vi.mocked(recordAudio).mock.calls).toEqual([[expect.anything(), { ...made, createdAt: expect.any(Number) as number }]])
    expect(vi.mocked(pruneAudioAssets)).toHaveBeenCalledTimes(1)
  })

  it('REQ-011 refuses bad input and text with nothing to say', async () => {
    expect(await speak({ data: { ...data, text: 'a'.repeat(601) } })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(record).not.toHaveBeenCalled()
    vi.mocked(record).mockResolvedValue(null)
    expect(await speak({ data })).toMatchObject({ ok: false, error: { code: 'invalid' } })
  })
})
