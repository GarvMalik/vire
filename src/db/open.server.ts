/** Opening the database: one folder, one instance, one write queue, checked before use. */
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import type { Client } from '@libsql/client'
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql'
import { studyDayOf } from '../lib/shared/day'
import {
  backupPath, DB_FILE, hasCopies, hasDailyBackup, makeBackup, newestCopy, recoverRestore, restoreFiles, type BackupKind, type Whose,
} from './backup.server'
import { syncContent } from './content.server'
import { modeFromEnv, resolveDataDir, type Mode } from './datadir.server'
import { DataError, explain, restoreCommands, UntouchedError } from './errors.server'
import { acquireLock } from './lock.server'
import { configureConnection, connect, migrateAndCheck, migrationsFolder, pendingMigrations, rehearseMigration } from './migrate.server'
import { DEFAULT_PROFILE_ID, PROFILES_FILE, reapSupersededGenerations, resolveActiveProfile, resolveProfileDbPath } from './profiles.server'
import { createSnapshot, DAILY_REASON, hasDailySnapshot } from './snapshots.server'

export { DataError }

/** `problem`, followed by what to do about it. */
async function withAdvice(problem: string, dir: string, mode: Mode, whose: Whose): Promise<DataError> {
  const { list, restore } = restoreCommands(mode, whose.profileId)
  const copy = await newestCopy(dir, whose)
  const found = copy
    ? `The newest copy is ${copy.name}, with ${copy.reviews} ${copy.reviews === 1 ? 'review' : 'reviews'}.`
    : 'No copy that can be read was found.'
  return new DataError(`${problem} ${found} Run \`${list}\` to see the copies, then \`${restore}\`.`)
}

const isDamage = (error: unknown): boolean =>
  error instanceof Error && /SQLITE_(CORRUPT|NOTADB)/.test(`${(error as { code?: string }).code ?? ''} ${error.message}`)

/** `contentDir` overrides the folder of supplied content, as VIRE_CONTENT_DIR does. */
export type OpenOptions = {
  mode?: Mode
  dir?: string
  now?: number
  contentDir?: string
  profileId?: string
  file?: string
  seeded?: boolean
}

export type Db = {
  readonly mode: Mode
  readonly dir: string
  readonly profileId: string
  readonly dbFile: string
  readonly seeded: boolean
  readonly readOnly?: boolean
  readonly client: Client
  readonly orm: LibSQLDatabase
  /** Set if supplied content sync failed at startup so the interface can warn the learner (B7). */
  readonly contentSyncWarning: string | null
  /** Runs writes one at a time. Makes the study day's backup before the first one. */
  write<T>(now: number, work: () => Promise<T>): Promise<T>
  backup(what: BackupKind, now: number): Promise<string>
  restore(file: string, now: number): Promise<void>
  /** Refreshes the start copy if anything was written since the last copy, checkpoints WAL, and closes. */
  close(now?: number): Promise<void>
}

/**
 * The study day's snapshot (R7.1.2), once. The day's backup is made before it and must succeed, so a
 * snapshot that fails is reported and does not keep the user from studying.
 */
async function dailySnapshot(dir: string, dbFile: string, profileId: string, now: number): Promise<void> {
  try {
    if (!hasDailySnapshot(dir, profileId, now)) await createSnapshot({ dir, dbFile, profileId, snapshotClass: 'auto', reason: DAILY_REASON, now })
  } catch (error) {
    console.error('daily snapshot failed:', error instanceof Error ? error.name : 'unknown error')
  }
}

export function cleanScratch(dir: string): void {
  rmSync(join(dir, '.scratch'), { recursive: true, force: true })
}

export async function openDatabase(options: OpenOptions = {}): Promise<Db> {
  const mode = options.mode ?? modeFromEnv()
  const dir = resolveDataDir(mode, options.dir)
  const now = options.now ?? Date.now()
  const release = acquireLock(dir)
  const folder = migrationsFolder()

  const start = async (): Promise<{ client: Client; profileId: string; dbFile: string; seeded: boolean }> => {
    const hasProfiles = existsSync(join(dir, PROFILES_FILE))
    const active = hasProfiles ? resolveActiveProfile(dir) : null
    const profileId = options.profileId ?? active?.id ?? DEFAULT_PROFILE_ID
    const dbFile = options.file ?? (active ? resolveProfileDbPath(dir, active) : join(dir, DB_FILE))
    const seeded = options.seeded ?? active?.seeded ?? true
    const whose: Whose = { profileId, dbFile }
    recoverRestore(dir, whose)
    cleanScratch(dir)
    if (hasProfiles) reapSupersededGenerations(dir)

    const existed = existsSync(dbFile) && statSync(dbFile).size > 0
    // `vire.db` is made at the first start, so it is missed only if there are copies of it. Every other file
    // was complete before profiles.json named it, so without it something has gone wrong.
    const isFirstFile = dbFile === join(dir, DB_FILE)
    const mustExist = isFirstFile ? hasCopies(dir, whose) : active !== null && options.file === undefined
    const missing = isFirstFile
      ? `There is no database in ${dir}, but there are copies of one. Vire will not start empty.`
      : `The database of the profile ${active?.name ?? profileId} is missing: there is no ${relative(dir, dbFile)} in ${dir}. Vire will not start empty.`
    // Before connecting, which would create the file.
    if (mustExist && !existed) throw await withAdvice(missing, dir, mode, whose)
    mkdirSync(dirname(dbFile), { recursive: true })
    const damaged = `The database in ${dir} is damaged.`
    let client: Client | undefined
    try {
      client = connect(dbFile)
      if (existed) {
        const check = (await client.execute('PRAGMA quick_check')).rows
        if (check.length !== 1 || check[0]?.quick_check !== 'ok') throw await withAdvice(damaged, dir, mode, whose)
      }
      const { pending, hasData } = await pendingMigrations(client, folder)
      if (mustExist && !hasData) throw new DataError(missing)
      await configureConnection(client)
      if (pending > 0 && hasData) {
        await rehearseMigration(client, dir, folder)
        await makeBackup(dir, { kind: 'change', reason: 'migration' }, now, whose)
        // A safety snapshot, so that the day's own does not push it out (R7.1.2). Without it nothing is migrated.
        await createSnapshot({ dir, dbFile, profileId, snapshotClass: 'safety', reason: 'pre-migration', now })
      }
      await migrateAndCheck(client, folder)
      if (!hasDailyBackup(dir, now, whose)) await makeBackup(dir, { kind: 'daily' }, now, whose)
      await makeBackup(dir, { kind: 'start' }, now, whose)
      await dailySnapshot(dir, dbFile, profileId, now)
      return { client, profileId, dbFile, seeded }
    } catch (caught) {
      client?.close()
      const error = explain(caught)
      if (error instanceof UntouchedError) throw error
      if (isDamage(error)) throw await withAdvice(damaged, dir, mode, whose)
      // The checks know what is wrong; only here is it known what to do about it.
      if (error instanceof DataError && !error.message.includes(restoreCommands(mode).list)) throw await withAdvice(error.message, dir, mode, whose)
      throw error
    }
  }

  let opened: { client: Client; profileId: string; dbFile: string; seeded: boolean }
  try {
    opened = await start()
  } catch (error) {
    release()
    throw error
  }
  let { client } = opened
  const { profileId, dbFile, seeded } = opened
  const whose: Whose = { profileId, dbFile }
  let orm = drizzle(client)
  let tail: Promise<unknown> = Promise.resolve()
  let closed = false
  /** Whether anything was written since the last copy. */
  let unsaved = false
  /** The study day whose snapshot has been seen to, so that not every write looks in the folder. */
  let snapshotDay = studyDayOf(now)

  const copy = async (what: BackupKind, at: number): Promise<string> => {
    const path = await makeBackup(dir, what, at, whose)
    unsaved = false
    return path
  }

  /** The one queue through which every write and every copy goes. */
  const queued = <T>(work: () => Promise<T>): Promise<T> => {
    const run = tail.then(() => {
      if (closed) throw new Error('The database is closed.')
      return work()
    })
    tail = run.catch(() => undefined)
    return run
  }

  let closing: Promise<void> | undefined
  let contentSyncWarning: string | null = null

  const db: Db = {
    mode,
    dir,
    profileId,
    dbFile,
    seeded,
    get client() {
      return client
    },
    get orm() {
      return orm
    },
    get contentSyncWarning() {
      return contentSyncWarning
    },
    write: (at, work) =>
      queued(async () => {
        try {
          if (!hasDailyBackup(dir, at, whose)) await copy({ kind: 'daily' }, at)
          if (snapshotDay !== studyDayOf(at)) {
            snapshotDay = studyDayOf(at)
            await dailySnapshot(dir, dbFile, profileId, at)
          }
          unsaved = true
          return await work()
        } catch (error) {
          throw explain(error)
        }
      }),
    backup: (what, at) =>
      queued(() =>
        copy(what, at).catch((error: unknown) => {
          throw explain(error)
        }),
      ),
    restore: (file, at) =>
      queued(async () => {
        const source = backupPath(dir, file, whose)
        client.close()
        try {
          await restoreFiles(dir, source, folder, at, whose)
        } finally {
          client = connect(dbFile)
          await configureConnection(client)
          orm = drizzle(client)
          unsaved = true
        }
      }),
    close: (at = Date.now()) => (closing ??= shut(at)),
  }

  if (seeded) {
    try {
      const report = await syncContent(db, now, options.contentDir)
      if (report.status === 'failed' || report.broken.length > 0) {
        contentSyncWarning = 'Some supplied course content could not be loaded at startup. Your existing study data is safe.'
      }
    } catch (error) {
      // The sync is one transaction, so nothing is half done. Studying what is there beats not starting.
      console.error('content: the supplied content could not be loaded:', error instanceof Error ? error.name : 'unknown error')
      contentSyncWarning = 'Supplied course updates could not be loaded at startup. Your existing study data is safe.'
    }
  }
  return db

  async function shut(at: number): Promise<void> {
    await queued(async () => {
      try {
        if (unsaved) await copy({ kind: 'start' }, at)
      } catch (error) {
        // The data is safe in the database itself, so closing goes on.
        console.error('copy at close failed:', error instanceof Error ? error.name : 'unknown error')
      }
      try {
        await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
      } catch {
        // Best-effort checkpoint during shutdown; WAL recovery handles any remaining frames.
      }
    })
    closed = true
    client.close()
    cleanScratch(dir)
    release()
  }
}
