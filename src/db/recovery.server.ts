/**
 * Triple-locked Read-Only Recovery Mode over ephemeral scratch clones, plus non-destructive
 * Promote-to-Primary (REQ-6306, 6307). Strictly uses @libsql/client.
 */
import { chmodSync, copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Client } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import { v7 as uuidv7 } from 'uuid'
import type { ProfileId, RecoveryCounts, RecoveryState, SnapshotMeta } from '../lib/shared/profiles'
import type { Mode } from './datadir.server'
import { DataError } from './errors.server'
import { configureConnection, connect, migrateAndCheck, migrationsFolder, pendingMigrations } from './migrate.server'
import type { Db } from './open.server'
import { generationRelPath, readRegistry, type ProfileEntry } from './profiles.server'
import { createSnapshot, verifyDatabaseFile, verifySnapshotIntegrity } from './snapshots.server'

export class RecoveryReadOnlyError extends Error {
  readonly status = 409
  readonly code = 'RECOVERY_MODE_READ_ONLY'
  constructor(message = 'Recovery preview is read-only. Exit preview or promote this snapshot to make changes.') {
    super(message)
    this.name = 'RecoveryReadOnlyError'
  }
}

export type RecoveryHandle = {
  sessionId: string
  dir: string
  mode: Mode
  profileId: ProfileId
  snapshotId: string
  snapshotTimestamp: number
  snapshotLabel: string | null
  reason: string
  scratchDir: string
  scratchDbFile: string
  client: Client
  orm: LibSQLDatabase
  liveCounts: RecoveryCounts
  previewCounts: RecoveryCounts
}

export const INACTIVE_RECOVERY: RecoveryState = {
  active: false,
  sessionId: null,
  profileId: null,
  snapshotId: null,
  snapshotTimestamp: null,
  snapshotLabel: null,
  reason: null,
  liveCounts: null,
  previewCounts: null,
}

export function recoveryStateOf(handle: RecoveryHandle | null): RecoveryState {
  if (!handle) return INACTIVE_RECOVERY
  return {
    active: true,
    sessionId: handle.sessionId,
    profileId: handle.profileId,
    snapshotId: handle.snapshotId,
    snapshotTimestamp: handle.snapshotTimestamp,
    snapshotLabel: handle.snapshotLabel,
    reason: handle.reason,
    liveCounts: handle.liveCounts,
    previewCounts: handle.previewCounts,
  }
}

async function readCounts(file: string): Promise<RecoveryCounts> {
  const client = connect(file)
  try {
    const count = async (table: string): Promise<number> => {
      const row = (await client.execute(`SELECT count(*) AS n FROM ${table}`)).rows[0]
      return Number(row?.n ?? 0)
    }
    return {
      notes: await count('notes'),
      cards: await count('cards'),
      reviewLogs: await count('review_logs'),
    }
  } finally {
    client.close()
  }
}

/**
 * REQ-6306: Opens an immutable 0o444 snapshot inside an ephemeral `.scratch/<sessionId>/preview.db` clone.
 * - Verifies SHA-256 against the snapshot manifest before copying.
 * - Forward-migrates the scratch clone only if its schema is older than the running binary.
 * - Refuses snapshots from newer versions with an explicit upgrade-required error.
 * - Reopens the scratch clone with `PRAGMA query_only = ON` (Lock Layer 1).
 */
export async function enterRecoveryPreview(options: {
  dir: string
  mode: Mode
  liveDbFile: string
  profileId: ProfileId
  snapshotId: string
}): Promise<RecoveryHandle> {
  const { dbPath: archivePath, meta } = verifySnapshotIntegrity(options.dir, options.profileId, options.snapshotId)
  const sessionId = uuidv7()
  const scratchDir = join(options.dir, '.scratch', sessionId)
  const scratchDbFile = join(scratchDir, 'preview.db')
  mkdirSync(scratchDir, { recursive: true })

  try {
    copyFileSync(archivePath, scratchDbFile)
    chmodSync(scratchDbFile, 0o600)

    const folder = migrationsFolder()
    const probe = connect(scratchDbFile)
    try {
      const { pending, hasData } = await pendingMigrations(probe, folder)
      if (!hasData) throw new DataError('That snapshot does not contain a Vire database.')
      if (pending > 0) {
        await configureConnection(probe)
        await migrateAndCheck(probe, folder)
        await probe.execute('PRAGMA wal_checkpoint(TRUNCATE)')
      }
    } finally {
      probe.close()
    }

    const client = connect(scratchDbFile)
    try {
      await client.execute('PRAGMA foreign_keys = ON')
      await client.execute('PRAGMA busy_timeout = 5000')
      await client.execute('PRAGMA query_only = ON')
    } catch (error) {
      client.close()
      throw error
    }

    const [liveCounts, previewCounts] = await Promise.all([readCounts(options.liveDbFile), readCounts(scratchDbFile)])
    return {
      sessionId,
      dir: options.dir,
      mode: options.mode,
      profileId: options.profileId,
      snapshotId: meta.id,
      snapshotTimestamp: meta.timestamp,
      snapshotLabel: meta.label,
      reason: meta.reason,
      scratchDir,
      scratchDbFile,
      client,
      orm: drizzle(client),
      liveCounts,
      previewCounts,
    }
  } catch (error) {
    rmSync(scratchDir, { recursive: true, force: true })
    throw error
  }
}

/** Closes the scratch client and deletes the ephemeral `.scratch/<sessionId>` directory. */
export function exitRecoveryPreview(handle: RecoveryHandle): void {
  try {
    handle.client.close()
  } finally {
    rmSync(handle.scratchDir, { recursive: true, force: true })
  }
}

/** Exposes a recovery handle as a read-only Db whose write/backup/restore methods throw RecoveryReadOnlyError. */
export function asReadOnlyDb(handle: RecoveryHandle): Db {
  const refuse = () => Promise.reject(new RecoveryReadOnlyError())
  return {
    mode: handle.mode,
    dir: handle.dir,
    profileId: handle.profileId,
    dbFile: handle.scratchDbFile,
    seeded: true,
    readOnly: true,
    client: handle.client,
    orm: handle.orm,
    contentSyncWarning: null,
    write: refuse,
    backup: refuse,
    restore: refuse,
    close: () => Promise.resolve(exitRecoveryPreview(handle)),
  }
}

/**
 * REQ-6307: Non-destructive Promote-to-Primary preparation.
 * 1. Mandatory verified `pre-promote` safety snapshot of the live profile FIRST (aborts if it fails).
 * 2. Clones and forward-migrates the immutable target snapshot into `profiles/<id>/gen-(N+1).db`.
 * 3. Runs full integrity/FK/FTS5 verification on the new generation before returning it for atomic pointer flip.
 */
export async function preparePromoteSnapshot(options: {
  dir: string
  liveDbFile: string
  profileId: ProfileId
  snapshotId: string
  now: number
}): Promise<{ nextEntry: ProfileEntry; prePromoteSnapshot: SnapshotMeta }> {
  const { dbPath: archivePath } = verifySnapshotIntegrity(options.dir, options.profileId, options.snapshotId)

  // Step 1: Mandatory safety snapshot of live state before any promotion.
  const prePromoteSnapshot = await createSnapshot({
    dir: options.dir,
    dbFile: options.liveDbFile,
    profileId: options.profileId,
    snapshotClass: 'safety',
    reason: 'pre-promote',
    now: options.now,
    protectedSnapshotId: options.snapshotId,
  })

  const reg = readRegistry(options.dir)
  const current = reg.profiles[options.profileId]
  if (!current) throw new DataError(`Profile ${options.profileId} is not registered.`)

  const nextGeneration = current.generation + 1
  const relPath = generationRelPath(options.profileId, nextGeneration)
  const targetFile = join(options.dir, relPath)
  mkdirSync(dirname(targetFile), { recursive: true })
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${targetFile}${suffix}`, { force: true })

  // Step 2: Clone immutable archive into clean gen-(N+1).db using @libsql/client VACUUM INTO.
  const source = connect(archivePath)
  try {
    await source.execute({ sql: 'VACUUM INTO ?', args: [targetFile] })
  } finally {
    source.close()
  }

  // Step 3: Forward-migrate if older schema, checkpoint WAL, and verify integrity/FK/FTS5.
  const promoted = connect(targetFile)
  try {
    await configureConnection(promoted)
    await migrateAndCheck(promoted, migrationsFolder())
    await promoted.execute('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    promoted.close()
  }
  await verifyDatabaseFile(targetFile)

  return {
    nextEntry: { ...current, generation: nextGeneration, dbPath: relPath },
    prePromoteSnapshot,
  }
}
