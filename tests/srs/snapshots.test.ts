/** REQ-6303, 6308: Verified VACUUM INTO snapshots, integrity/FK/FTS5/SHA-256/0o444 checks, and GFS pruning. */
import { chmodSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { DAY_MS } from '~/lib/shared/day'
import {
  createSnapshot,
  deleteSnapshotFile,
  listSnapshots,
  profileSnapshotsDir,
  pruneSnapshots,
  setSnapshotPinned,
  sha256File,
  verifySnapshotIntegrity,
} from '~/db/snapshots.server'
import { at, cleanUp, grade, openTest, seeded, start, tempDir } from './helpers'

afterAll(cleanUp)

describe('verified VACUUM INTO snapshots and GFS pruning', () => {
  it('REQ-6303 creates verified 0o444 VACUUM INTO snapshot with SHA-256 and detects tampering', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    await grade(db, view, 3, at(1))

    const meta = await createSnapshot({
      dir: db.dir,
      dbFile: db.dbFile,
      profileId: db.profileId,
      snapshotClass: 'manual',
      reason: 'manual-checkpoint',
      label: 'Before editing',
      now: at(1, 12),
    })

    expect(meta.class).toBe('manual')
    expect(meta.label).toBe('Before editing')
    expect(meta.rowCounts.reviewLogs).toBe(1)
    expect(meta.rowCounts.studyEpochs).toBe(1)
    expect(meta.migrationCount).toBeGreaterThanOrEqual(6)
    expect(meta.sha256).toHaveLength(64)

    const dbPath = join(profileSnapshotsDir(db.dir, db.profileId), `${meta.id}.db`)
    expect(statSync(dbPath).mode & 0o777).toBe(0o444)
    expect(sha256File(dbPath)).toBe(meta.sha256)
    expect(verifySnapshotIntegrity(db.dir, db.profileId, meta.id).meta.id).toBe(meta.id)

    // Tampering with the snapshot archive is caught by SHA-256 verification.
    chmodSync(dbPath, 0o600)
    writeFileSync(dbPath, 'corrupted-bytes')
    expect(() => verifySnapshotIntegrity(db.dir, db.profileId, meta.id)).toThrow(/checksum mismatch/)
  })

  it('REQ-6308 GFS pruner keeps 100% pinned, latest 10 safety+manual, 7d+4w+6m auto, and protected preview snapshot', async () => {
    const db = await seeded()

    // Create 2 pinned snapshots.
    const p1 = await createSnapshot({ dir: db.dir, dbFile: db.dbFile, profileId: db.profileId, snapshotClass: 'pinned', reason: 'pin', now: at(1) })
    const p2 = await createSnapshot({ dir: db.dir, dbFile: db.dbFile, profileId: db.profileId, snapshotClass: 'pinned', reason: 'pin', now: at(2) })

    // Create 13 safety+manual snapshots -> pruner keeps latest 10 plus any protected one.
    const smIds: string[] = []
    for (let i = 0; i < 13; i++) {
      const m = await createSnapshot({
        dir: db.dir,
        dbFile: db.dbFile,
        profileId: db.profileId,
        snapshotClass: i % 2 === 0 ? 'safety' : 'manual',
        reason: `sm-${i}`,
        now: at(1) + i * 60_000,
      })
      smIds.push(m.id)
    }

    const listed = listSnapshots(db.dir, db.profileId)
    const ids = new Set(listed.snapshots.map((s) => s.id))
    expect(ids.has(p1.id)).toBe(true)
    expect(ids.has(p2.id)).toBe(true)
    const remainingSm = listed.snapshots.filter((s) => s.class === 'safety' || s.class === 'manual')
    expect(remainingSm).toHaveLength(10)
    expect(ids.has(smIds[0]!)).toBe(false)
    expect(ids.has(smIds[12]!)).toBe(true)

    // Pinning promotes manual -> pinned; deleting requires exact snapshot id.
    const pinned = setSnapshotPinned(db.dir, db.profileId, smIds[12]!, true)
    expect(pinned.class).toBe('pinned')
    expect(() => deleteSnapshotFile(db.dir, db.profileId, p1.id, 'wrong')).toThrow(/exact snapshot identifier/)
    expect(() => deleteSnapshotFile(db.dir, db.profileId, p1.id, p1.id, p1.id)).toThrow(/Exit recovery preview/)
    deleteSnapshotFile(db.dir, db.profileId, p1.id, p1.id)
    expect(listSnapshots(db.dir, db.profileId).snapshots.some((s) => s.id === p1.id)).toBe(false)

    // Create 10 auto snapshots across 10 consecutive days -> pruner keeps 7 daily + weekly/monthly buckets.
    for (let d = 0; d < 10; d++) {
      await createSnapshot({
        dir: db.dir,
        dbFile: db.dbFile,
        profileId: db.profileId,
        snapshotClass: 'auto',
        reason: 'daily',
        now: at(1) + d * DAY_MS,
      })
    }
    const autos = listSnapshots(db.dir, db.profileId).snapshots.filter((s) => s.class === 'auto')
    expect(autos.length).toBeGreaterThanOrEqual(7)
    expect(autos.length).toBeLessThanOrEqual(10)
    expect(pruneSnapshots(db.dir, db.profileId)).toEqual([])
  })

  it('R7.1.2 each study day gets one verified snapshot by itself, at the start or before the first write', async () => {
    const dir = tempDir()
    const daily = () => listSnapshots(dir, 'default').snapshots.filter((s) => s.class === 'auto' && s.reason === 'daily')
    const db = await openTest(dir, at(1))
    expect(daily()).toHaveLength(1)
    await db.write(at(1, 23), () => Promise.resolve())
    // Still the same study day until 04:00.
    await db.write(at(2, 3, 59), () => Promise.resolve())
    expect(daily()).toHaveLength(1)
    await db.write(at(2, 4), () => Promise.resolve())
    await db.write(at(2, 5), () => Promise.resolve())
    expect(daily()).toHaveLength(2)
    for (const s of daily()) expect(verifySnapshotIntegrity(dir, 'default', s.id).meta.sha256).toBe(s.sha256)
    await db.close(at(2, 5))
    await openTest(dir, at(2, 6))
    expect(daily()).toHaveLength(2)
  })

  it('R7.1.2 a day whose snapshot fails can still be studied', async () => {
    const dir = tempDir()
    const db = await openTest(dir, at(1))
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    rmSync(profileSnapshotsDir(dir, 'default'), { recursive: true, force: true })
    writeFileSync(profileSnapshotsDir(dir, 'default'), 'in the way')
    await expect(db.write(at(2), () => Promise.resolve('saved'))).resolves.toBe('saved')
    expect(said).toHaveBeenCalledWith('daily snapshot failed:', expect.any(String))
    said.mockRestore()
  })

  it('R7.1.2 a snapshot from the small hours is kept beside the one of the next study day', async () => {
    const db = await seeded()
    const make = (now: number) => createSnapshot({ dir: db.dir, dbFile: db.dbFile, profileId: db.profileId, snapshotClass: 'auto', reason: 'daily', now })
    const [night, morning] = [await make(at(10, 3)), await make(at(10, 9))]
    const ids = listSnapshots(db.dir, db.profileId).snapshots.map((s) => s.id)
    expect(ids).toEqual(expect.arrayContaining([night.id, morning.id]))
  })

  it('R7.1.3 a snapshot carries the version in package.json', async () => {
    const db = await seeded()
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
    expect(listSnapshots(db.dir, db.profileId).snapshots[0]?.appVersion).toBe(version)
  })
})
