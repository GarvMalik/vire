import { afterAll, describe, expect, it, vi } from 'vitest'
import type * as backup from '~/db/backup.server'
import { studyDb } from '~/server/db.server'
import { closeDb } from '~/server/shutdown.server'
import { at, cleanUp, openTest, rows, seeded, tempDir } from './helpers'

const disk = vi.hoisted(() => ({ full: false }))
vi.mock('~/db/backup.server', async (original) => {
  const real = await original<typeof backup>()
  return {
    ...real,
    makeBackup: (...args: Parameters<typeof backup.makeBackup>) =>
      disk.full ? Promise.reject(Object.assign(new Error('SQLITE_FULL: database or disk is full'), { code: 'SQLITE_FULL' })) : real.makeBackup(...args),
  }
})
afterAll(async () => {
  vi.unstubAllEnvs()
  await cleanUp()
})

describe('REQ-020 a full disk', () => {
  it('is named when the copy of the day does not fit, and the write works once there is room', async () => {
    const db = await seeded()
    const write = () => db.write(at(2), () => rows(db, "UPDATE notes SET lemma = lemma || '!'"))
    disk.full = true
    await expect(write()).rejects.toThrow(/disk is full.*reviews are safe/)
    disk.full = false
    await write()
    expect(await rows(db, "SELECT count(*) AS n FROM notes WHERE lemma LIKE '%!'")).not.toEqual([{ n: 0 }])
  })

  it('is named at the start, without advice to restore an older copy, and the next try opens', async () => {
    const db = await openTest()
    await db.close()
    disk.full = true
    const failure = await openTest(db.dir, at(3)).catch((error: unknown) => error as Error)
    expect((failure as Error).message).toMatch(/disk is full.*reviews are safe/)
    expect((failure as Error).message).not.toMatch(/restore|copies/)

    vi.stubEnv('VIRE_MODE', 'test')
    vi.stubEnv('VIRE_DATA_DIR', tempDir())
    const shown = await studyDb()
    expect(shown.ok ? '' : shown.error.message).toMatch(/^The disk is full\./)
    disk.full = false
    expect((await studyDb()).ok).toBe(true)
    await closeDb()
    await openTest(db.dir, at(3))
  })
})
