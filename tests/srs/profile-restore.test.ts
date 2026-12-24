/** REQ-020 with profiles and generations: copies belong to a profile, and a restore reaches the database in use. */
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listBackups, restoreFiles, restoreSteps } from '~/db/backup.server'
import { connect, migrationsFolder } from '~/db/migrate.server'
import type { Db } from '~/db/open.server'
import { createProfile, readRegistry, setActiveProfile, writeRegistryAtomic } from '~/db/profiles.server'
import { prepareCleanSeedReset } from '~/db/reset-service.server'
import { loadStarter } from '~/db/starter.server'
import { at, cleanUp, grade, openTest, rows, seeded, start, tempDir } from './helpers'

vi.setConfig({ testTimeout: 60_000 })
afterEach(cleanUp)

const logs = async (db: Db) => (await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]?.n
const logsIn = async (file: string) => {
  const client = connect(file)
  try {
    return Number((await client.execute('SELECT count(*) AS n FROM review_logs')).rows[0]?.n)
  } finally {
    client.close()
  }
}

async function review(db: Db, times: number, now: number): Promise<void> {
  let view = await start(db, now)
  for (let i = 0; i < times; i++) view = await grade(db, view, 3, now)
}

/** Two reviews in `vire.db`, then a clean reset, so that `gen-0001.db` is in use. */
async function afterReset(): Promise<{ db: Db; copy: string }> {
  const first = await seeded()
  await review(first, 2, at(1))
  const copy = await first.backup({ kind: 'change', reason: 'manual' }, at(1, 11))
  const { nextEntry } = await prepareCleanSeedReset({ dir: first.dir, profileId: first.profileId, liveDbFile: first.dbFile, now: at(1, 12) })
  const reg = readRegistry(first.dir)
  writeRegistryAtomic(first.dir, { ...reg, profiles: { ...reg.profiles, [nextEntry.id]: nextEntry } })
  await first.close(at(1, 12))
  return { db: await openTest(first.dir, at(1, 13)), copy }
}

/** The default profile with two reviews, and a second one, in use, with one. */
async function twoProfiles(): Promise<{ db: Db; dir: string }> {
  const first = await seeded()
  await review(first, 2, at(1))
  await createProfile({ dir: first.dir, name: 'Work', seeded: false, now: at(1, 11) })
  await first.close(at(1, 11))
  setActiveProfile(first.dir, 'work')
  const db = await openTest(first.dir, at(1, 12))
  await loadStarter(db, at(1, 12))
  await review(db, 1, at(1, 12))
  return { db, dir: first.dir }
}

const refusal = async (dir: string) => {
  const error: unknown = await openTest(dir, at(1, 20)).then(() => null, (e: unknown) => e)
  expect(error).toMatchObject({ name: 'DataError' })
  return (error as Error).message
}

const cli = (dir: string, ...args: string[]) =>
  promisify(execFile)('node_modules/.bin/tsx', ['src/db/cli.ts', ...args], { env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: dir } })

describe('restoring with profiles', () => {
  it('REQ-020 after a clean reset, restores into the generation in use', async () => {
    const { db, copy } = await afterReset()
    expect(db.dbFile).toBe(join(db.dir, 'profiles/default/gen-0001.db'))
    expect(await logs(db)).toBe(0)
    await db.restore(copy, at(1, 14))
    expect(await logs(db)).toBe(2)
    await db.close(at(1, 14))
    expect(await logs(await openTest(db.dir, at(1, 15)))).toBe(2)
  })

  it('REQ-020 each profile keeps copies of its own, and restoring one leaves the other alone', async () => {
    const { db, dir } = await twoProfiles()
    const copy = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 13))
    await review(db, 1, at(1, 14))
    expect((await listBackups(dir, db)).every((b) => b.reviews <= 1)).toBe(true)
    expect((await listBackups(dir)).some((b) => b.reviews === 2)).toBe(true)
    expect((await listBackups(dir, db)).map((b) => b.name)).toContain('daily-2026-12-01.db')

    await db.restore(copy, at(1, 15))
    expect(await logs(db)).toBe(1)
    expect(await logsIn(join(dir, 'vire.db'))).toBe(2)
    await db.close(at(1, 15))
    setActiveProfile(dir, 'default')
    expect(await logs(await openTest(dir, at(1, 16)))).toBe(2)
  })

  it('REQ-020 a restore killed between any two steps leaves the old generation or the new one', async () => {
    let steps = 1
    for (let done = 0; done <= steps; done++) {
      const { db, copy } = await afterReset()
      await loadStarter(db, at(1, 13))
      await review(db, 3, at(1, 13))
      await db.close(at(1, 13))
      const all = await restoreSteps(db.dir, copy, migrationsFolder(), at(1, 14), db)
      steps = all.length
      for (const step of all.slice(0, done)) await step()
      const after = await openTest(db.dir, at(1, 15))
      expect([done, await logs(after)]).toEqual([done, done === steps ? 2 : 3])
      expect(await logsIn(join(db.dir, 'vire.db'))).toBe(2)
      await after.close()
    }
    expect(steps).toBeGreaterThan(8)
  })

  it('REQ-020 the restore command works on the profile in use, or on the one it is given', async () => {
    const { db, dir } = await twoProfiles()
    await db.backup({ kind: 'change', reason: 'manual' }, at(1, 13))
    await review(db, 1, at(1, 14))
    await db.close(at(1, 14))
    const name = readdirSync(join(dir, 'backups/profiles/work')).find((n) => n.endsWith('-manual.db'))!
    expect((await cli(dir, 'list')).stdout).toContain(name)
    expect((await cli(dir, 'list', '--profile=default')).stdout).not.toContain(name)
    expect((await cli(dir, 'restore', name)).stdout).toContain('1 reviews are newer')
    await cli(dir, 'restore', name, '--yes')
    expect(await logsIn(db.dbFile)).toBe(1)
    expect(await logsIn(join(dir, 'vire.db'))).toBe(2)
    await expect(cli(dir, 'list', '--profile=nobody')).rejects.toThrow(/no profile/)
  })
})

describe('a missing generation', () => {
  it('REQ-020 is not replaced by an empty database, and a copy can be put back', async () => {
    const { db } = await afterReset()
    await loadStarter(db, at(1, 13))
    await review(db, 1, at(1, 13))
    await db.close(at(1, 13))
    for (const end of ['', '-wal', '-shm']) rmSync(`${db.dbFile}${end}`, { force: true })
    const message = await refusal(db.dir)
    expect(message).toContain('gen-0001.db')
    expect(message).toContain('will not start empty')
    expect(message).toContain('`pnpm db restore <file>`')
    expect(existsSync(db.dbFile)).toBe(false)
    await restoreFiles(db.dir, 'start.db', migrationsFolder(), at(1, 21), db)
    expect(await logs(await openTest(db.dir, at(1, 22)))).toBe(1)
  })

  it('REQ-020 of a second profile is refused even without copies, and the advice names the profile', async () => {
    const { db, dir } = await twoProfiles()
    await db.close(at(1, 13))
    renameSync(db.dbFile, `${db.dbFile}.away`)
    expect(await refusal(dir)).toMatch(/with 1 review\. .*--profile=work/)
    rmSync(join(dir, 'backups'), { recursive: true })
    expect(await refusal(dir)).toContain('will not start empty')
    renameSync(`${db.dbFile}.away`, db.dbFile)
    expect(await logs(await openTest(tempDir(), at(1)))).toBe(0)
    expect(await logs(await openTest(dir, at(1, 23)))).toBe(1)
  })
})
