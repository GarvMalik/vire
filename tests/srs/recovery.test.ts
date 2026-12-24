/** REQ-6304, 6305, 6306, 6307: Epoch-scoped Memory-Only Reset, Clean Seed Reset, Triple-Locked Recovery Mode, and Promote-to-Primary. */
import { chmodSync, copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import * as library from '~/db/library-service.server'
import * as memory from '~/db/memory-service.server'
import { assertGuards, connect, EXPECTED_TRIGGERS } from '~/db/migrate.server'
import { openDatabase } from '~/db/open.server'
import { readRegistry, writeRegistryAtomic } from '~/db/profiles.server'
import { asReadOnlyDb, enterRecoveryPreview, exitRecoveryPreview, preparePromoteSnapshot, RecoveryReadOnlyError } from '~/db/recovery.server'
import { memoryOnlyReset, prepareCleanSeedReset } from '~/db/reset-service.server'
import { APP_VERSION, createSnapshot, listSnapshots, profileSnapshotsDir, sha256File } from '~/db/snapshots.server'
import { setRecoveryHandle } from '~/server/db.server'
import * as profileHandlers from '~/server/profiles-handlers.server'
import * as studyHandlers from '~/server/study-handlers.server'
import { DEFAULT_SETTINGS } from '~/lib/shared/scheduling'
import { at, cleanUp, grade, rows, seeded, start, tempDir, unwrap } from './helpers'
import { fixture, writeContent } from './content-fixtures'

afterAll(cleanUp)

describe('epoch-scoped Memory-Only Reset and Clean Seed Reset', () => {
  it('REQ-6304 preserves append-only review_logs and triggers while resetting cards into Epoch 2', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    const firstCardId = view.current!.id
    view = await grade(db, view, 3, at(1))
    await grade(db, view, 3, at(1, 10, 1))
    // Suspend one card so we can verify keepSuspended: true.
    await rows(db, `UPDATE cards SET suspended_at = ${at(1)} WHERE id = '${firstCardId}'`)

    expect(unwrap(await memory.getMemoryStats(db, null, at(1))).reviews).toBe(2)

    const reset = await memoryOnlyReset(db, { keepSuspended: true }, at(2))
    expect(reset.epochId).toBe(2)
    expect(reset.logsPreserved).toBe(2)
    expect(reset.cardsReset).toBeGreaterThan(0)
    expect(reset.snapshot.class).toBe('safety')
    expect(reset.snapshot.reason).toBe('pre-memory-reset')

    // All 3 append-only review_logs triggers remain intact and refuse deletion.
    await assertGuards(db.client)
    const triggers = (await rows<{ name: string }>(db, "SELECT name FROM sqlite_master WHERE type = 'trigger'")).map((r) => r.name)
    for (const expected of EXPECTED_TRIGGERS) expect(triggers).toContain(expected)
    await expect(db.client.execute('DELETE FROM review_logs')).rejects.toThrow(/append-only/)

    // Cards are back to state=0, reps=0, while suspended_at was preserved and Epoch 1 logs remain intact.
    expect(await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM cards WHERE state <> 0')).toEqual([{ n: 0 }])
    expect(await rows<{ suspended_at: number | null }>(db, `SELECT suspended_at FROM cards WHERE id = '${firstCardId}'`)).toEqual([
      { suspended_at: at(1) },
    ])
    expect(await rows<{ epoch_id: number }>(db, 'SELECT DISTINCT epoch_id FROM review_logs')).toEqual([{ epoch_id: 1 }])

    // Active stats scope to Epoch 2 (0 reviews), while scope: 'all' shows all 2 lifetime reviews.
    const currentStats = unwrap(await memory.getMemoryStats(db, { scope: 'current' }, at(2)))
    expect(currentStats.reviews).toBe(0)
    expect(currentStats.epoch).toEqual({ id: 2, count: 2, lifetimeReviews: 2, scope: 'current' })
    const lifetimeStats = unwrap(await memory.getMemoryStats(db, { scope: 'all' }, at(2)))
    expect(lifetimeStats.reviews).toBe(2)
    expect(lifetimeStats.epoch).toEqual({ id: 2, count: 2, lifetimeReviews: 2, scope: 'all' })

    // New grades stamp epoch_id = 2.
    const freshSession = await start(db, at(2))
    await grade(db, freshSession, 3, at(2))
    expect(unwrap(await memory.getMemoryStats(db, { scope: 'current' }, at(2))).reviews).toBe(1)
    expect(unwrap(await memory.getMemoryStats(db, { scope: 'all' }, at(2))).reviews).toBe(3)
  })

  it('REQ-6305 cleanSeedReset captures pre-clean-seed safety snapshot and builds verified gen-(N+1).db', async () => {
    const dir = tempDir()
    const contentDir = writeContent(fixture())
    const db = await openDatabase({ mode: 'test', dir, now: at(1), contentDir })
    const alpha = unwrap(await library.listCollections(db, null, at(1))).find((c) => c.title === 'Alpha')!
    unwrap(await library.startCollection(db, { id: alpha.id, started: true }, at(1)))
    const view = await start(db, at(1))
    await grade(db, view, 3, at(1))

    const { nextEntry, snapshot } = await prepareCleanSeedReset({
      dir,
      profileId: db.profileId,
      liveDbFile: db.dbFile,
      now: at(2),
      contentDir,
    })
    await db.close()

    expect(snapshot.reason).toBe('pre-clean-seed')
    expect(snapshot.rowCounts.reviewLogs).toBe(1)
    expect(nextEntry.generation).toBe(1)
    expect(nextEntry.dbPath).toBe('profiles/default/gen-0001.db')

    const reg = readRegistry(dir)
    writeRegistryAtomic(dir, { ...reg, profiles: { ...reg.profiles, [nextEntry.id]: nextEntry } })
    const cleanDb = await openDatabase({ mode: 'test', dir, now: at(2), contentDir })
    try {
      expect(await rows<{ n: number }>(cleanDb, 'SELECT count(*) AS n FROM review_logs')).toEqual([{ n: 0 }])
      expect((await rows<{ n: number }>(cleanDb, 'SELECT count(*) AS n FROM notes'))[0]!.n).toBeGreaterThan(0)
    } finally {
      await cleanDb.close()
    }
  })
})

describe('triple-locked Read-Only Recovery Mode and Promote-to-Primary', () => {
  it('REQ-6306 REQ-6307 locks preview with PRAGMA query_only, leaves archive bit-identical, forward-migrates older fixtures in scratch, and promotes safely after pre-promote snapshot', async () => {
    const db = await seeded()
    const v1 = await start(db, at(1))
    await grade(db, v1, 3, at(1))

    // Capture a snapshot at 1 review.
    const snap = await createSnapshot({
      dir: db.dir,
      dbFile: db.dbFile,
      profileId: db.profileId,
      snapshotClass: 'manual',
      reason: 'checkpoint',
      label: 'One review',
      now: at(1, 12),
    })
    const archivePath = join(profileSnapshotsDir(db.dir, db.profileId), `${snap.id}.db`)
    const shaBefore = sha256File(archivePath)

    // Advance live DB to 2 reviews.
    const v2 = await start(db, at(2))
    await grade(db, v2, 3, at(2))
    expect(await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs')).toEqual([{ n: 2 }])

    // Enter Recovery Mode on the 1-review snapshot.
    const handle = await enterRecoveryPreview({
      dir: db.dir,
      mode: db.mode,
      liveDbFile: db.dbFile,
      profileId: db.profileId,
      snapshotId: snap.id,
    })
    expect(handle.liveCounts.reviewLogs).toBe(2)
    expect(handle.previewCounts.reviewLogs).toBe(1)
    expect(existsSync(handle.scratchDbFile)).toBe(true)

    // Layer 1: SQLite PRAGMA query_only = ON refuses any write on the scratch connection.
    await expect(handle.client.execute("INSERT INTO settings VALUES ('blocked', '1')")).rejects.toThrow(/readonly/)

    // Layer 2: Read-only Db wrapper throws RecoveryReadOnlyError (HTTP 409).
    const roDb = asReadOnlyDb(handle)
    await expect(roDb.write(at(2), () => Promise.resolve())).rejects.toBeInstanceOf(RecoveryReadOnlyError)

    // Immutable archive snapshot remains bit-identical.
    expect(sha256File(archivePath)).toBe(shaBefore)

    // Promote-to-Primary: takes mandatory pre-promote safety snapshot of the 2-review live state first,
    // then produces gen-0001.db with the 1-review snapshot state.
    const { nextEntry, prePromoteSnapshot } = await preparePromoteSnapshot({
      dir: db.dir,
      liveDbFile: db.dbFile,
      profileId: db.profileId,
      snapshotId: snap.id,
      now: at(3),
    })
    expect(prePromoteSnapshot.class).toBe('safety')
    expect(prePromoteSnapshot.reason).toBe('pre-promote')
    expect(prePromoteSnapshot.rowCounts.reviewLogs).toBe(2)
    expect(nextEntry.dbPath).toBe('profiles/default/gen-0001.db')

    const promotedClient = connect(join(db.dir, nextEntry.dbPath))
    try {
      const promotedCount = Number((await promotedClient.execute('SELECT count(*) AS n FROM review_logs')).rows[0]?.n ?? 0)
      expect(promotedCount).toBe(1)
    } finally {
      promotedClient.close()
    }

    // Exit Recovery Mode removes the ephemeral scratch folder cleanly.
    const scratchDir = handle.scratchDir
    exitRecoveryPreview(handle)
    expect(existsSync(scratchDir)).toBe(false)
    expect(listSnapshots(db.dir, db.profileId).snapshots.some((s) => s.id === prePromoteSnapshot.id)).toBe(true)
  })

  it('REQ-6306 forward-migrates an older Phase 2 snapshot in scratch only, leaving the archive bit-identical, and refuses newer-schema snapshots', async () => {
    const db = await seeded()
    const folder = profileSnapshotsDir(db.dir, db.profileId)
    mkdirSync(folder, { recursive: true })

    // Place older Phase 2 fixture as an immutable snapshot.
    const oldId = 'manual-phase2-fixture'
    const oldDbPath = join(folder, `${oldId}.db`)
    copyFileSync('tests/srs/fixtures/phase2.sqlite', oldDbPath)
    const oldSha = sha256File(oldDbPath)
    chmodSync(oldDbPath, 0o444)
    writeFileSync(
      join(folder, `${oldId}.meta.json`),
      JSON.stringify({
        id: oldId,
        profileId: db.profileId,
        class: 'manual',
        reason: 'legacy',
        label: 'Phase 2 fixture',
        timestamp: at(1),
        appVersion: '0.2.0',
        migrationCount: 2,
        latestMigrationHash: null,
        rowCounts: { notes: 1, cards: 1, reviewLogs: 8, studyEpochs: 0 },
        bytes: 1000,
        sha256: oldSha,
      }),
    )

    const handle = await enterRecoveryPreview({
      dir: db.dir,
      mode: db.mode,
      liveDbFile: db.dbFile,
      profileId: db.profileId,
      snapshotId: oldId,
    })
    try {
      // Scratch clone was forward-migrated (study_epochs exists and review_logs has 8 rows with epoch_id = 1).
      expect(handle.previewCounts.reviewLogs).toBe(8)
      const epochs = (await handle.client.execute('SELECT count(*) AS n FROM study_epochs')).rows[0]?.n
      expect(Number(epochs)).toBe(1)
      // Original 0o444 archive snapshot is untouched and bit-identical!
      expect(sha256File(oldDbPath)).toBe(oldSha)
    } finally {
      exitRecoveryPreview(handle)
    }

    // Newer-schema snapshot must be refused cleanly with scratch cleaned up.
    const futureId = 'manual-future-schema'
    const futureDbPath = join(folder, `${futureId}.db`)
    const live = connect(db.dbFile)
    await live.execute({ sql: 'VACUUM INTO ?', args: [futureDbPath] })
    live.close()
    const futureClient = connect(futureDbPath)
    await futureClient.execute("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('future-hash', 9999999999999)")
    futureClient.close()
    const futureSha = sha256File(futureDbPath)
    chmodSync(futureDbPath, 0o444)
    writeFileSync(
      join(folder, `${futureId}.meta.json`),
      JSON.stringify({
        id: futureId,
        profileId: db.profileId,
        class: 'manual',
        reason: 'future',
        label: null,
        timestamp: at(2),
        appVersion: APP_VERSION,
        migrationCount: 99,
        latestMigrationHash: 'future-hash',
        rowCounts: { notes: 0, cards: 0, reviewLogs: 0, studyEpochs: 1 },
        bytes: 1000,
        sha256: futureSha,
      }),
    )

    await expect(
      enterRecoveryPreview({
        dir: db.dir,
        mode: db.mode,
        liveDbFile: db.dbFile,
        profileId: db.profileId,
        snapshotId: futureId,
      }),
    ).rejects.toThrow(/newer version of Vire/)
  })

  it('REQ-6306 server middleware returns HTTP 409 RECOVERY_MODE_READ_ONLY on mutating server functions while allowing exitRecovery', async () => {
    const db = await seeded()
    const snap = await createSnapshot({
      dir: db.dir,
      dbFile: db.dbFile,
      profileId: db.profileId,
      snapshotClass: 'manual',
      reason: 'http-lock-test',
      now: at(1),
    })
    const handle = await enterRecoveryPreview({
      dir: db.dir,
      mode: db.mode,
      liveDbFile: db.dbFile,
      profileId: db.profileId,
      snapshotId: snap.id,
    })
    setRecoveryHandle(handle)
    try {
      const stateRes = await profileHandlers.getRecoveryState()
      expect(stateRes.ok && stateRes.data.active).toBe(true)

      // Mutating serverFn must reject with HTTP 409 Response carrying RECOVERY_MODE_READ_ONLY.
      let caught: unknown
      try {
        await studyHandlers.saveSettings({ data: DEFAULT_SETTINGS })
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(Response)
      const response = caught as Response
      expect(response.status).toBe(409)
      const body = (await response.json()) as { error?: { code?: string } }
      expect(body.error?.code).toBe('RECOVERY_MODE_READ_ONLY')

      // exitRecovery is allowed and clears Recovery Mode cleanly.
      const exited = await profileHandlers.exitRecovery()
      expect(exited.ok && exited.data.active).toBe(false)
    } finally {
      setRecoveryHandle(null)
    }
  })
})
