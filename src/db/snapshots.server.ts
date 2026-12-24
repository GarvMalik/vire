/**
 * Verified VACUUM INTO snapshots with integrity, FK, FTS5, SHA-256, 0o444 immutability and GFS pruning (REQ-6303, 6308).
 * Strictly uses @libsql/client for all SQLite operations.
 */
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { version } from '../../package.json'
import { studyDayOf } from '../lib/shared/day'
import { ProfileId, SnapshotClass, type SnapshotCounts, type SnapshotList, type SnapshotMeta } from '../lib/shared/profiles'
import { DataError } from './errors.server'
import { connect, logStats } from './migrate.server'

export const DISK_WARNING_BYTES = 500 * 1024 * 1024
export const SAFETY_MANUAL_KEEP = 10
export const AUTO_DAILY_KEEP = 7
export const AUTO_WEEKLY_KEEP = 4
export const AUTO_MONTHLY_KEEP = 6
/** The one place that states the version is package.json. */
export const APP_VERSION = version
/** `reason` of the snapshot that is made by itself once a study day. */
export const DAILY_REASON = 'daily'

const SnapshotMetaSchema = z.object({
  id: z.string().min(1),
  profileId: ProfileId,
  class: SnapshotClass,
  reason: z.string().min(1),
  label: z.string().nullable(),
  timestamp: z.number(),
  appVersion: z.string(),
  migrationCount: z.number().int().min(0),
  latestMigrationHash: z.string().nullable(),
  rowCounts: z.object({
    notes: z.number().int().min(0),
    cards: z.number().int().min(0),
    reviewLogs: z.number().int().min(0),
    studyEpochs: z.number().int().min(0),
  }),
  bytes: z.number().int().min(0),
  sha256: z.string().length(64),
})

export const snapshotsRoot = (dir: string): string => join(dir, 'snapshots')
export const profileSnapshotsDir = (dir: string, profileId: string): string => join(snapshotsRoot(dir), profileId)

const stamp = (now: number): string => new Date(now).toISOString().replace(/[:.]/g, '-')

export function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function writeJsonAtomic(file: string, value: unknown): void {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2), { flush: true })
  renameSync(tmp, file)
}

function safeUnlink(file: string): void {
  if (!existsSync(file)) return
  try {
    chmodSync(file, 0o600)
  } catch {
    // Ignore permission errors on platforms/paths where chmod is a no-op.
  }
  rmSync(file, { force: true })
}

export type VerifiedDbInfo = {
  migrationCount: number
  latestMigrationHash: string | null
  rowCounts: SnapshotCounts
}

/**
 * Verifies a SQLite database file using @libsql/client:
 * PRAGMA integrity_check, PRAGMA foreign_key_check, and FTS5 integrity-check on both virtual tables.
 */
export async function verifyDatabaseFile(file: string): Promise<VerifiedDbInfo> {
  const client = connect(file)
  try {
    const integrity = (await client.execute('PRAGMA integrity_check')).rows
    if (integrity.length !== 1 || integrity[0]?.integrity_check !== 'ok') {
      throw new DataError(`Snapshot integrity check failed for ${basename(file)}.`)
    }
    const fk = (await client.execute('PRAGMA foreign_key_check')).rows
    if (fk.length > 0) {
      throw new DataError(`Snapshot foreign key check failed with ${fk.length} violation(s).`)
    }
    const tables = new Set(
      (await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => (typeof r.name === 'string' ? r.name : '')),
    )
    if (tables.has('search_words')) {
      await client.execute("INSERT INTO search_words(search_words) VALUES('integrity-check')")
    }
    if (tables.has('search_parts')) {
      await client.execute("INSERT INTO search_parts(search_parts) VALUES('integrity-check')")
    }

    let migrationCount = 0
    let latestMigrationHash: string | null = null
    if (tables.has('__drizzle_migrations')) {
      const mRows = (await client.execute('SELECT hash FROM __drizzle_migrations ORDER BY id')).rows
      migrationCount = mRows.length
      const lastHash = mRows.length > 0 ? mRows[mRows.length - 1]?.hash : null
      latestMigrationHash = typeof lastHash === 'string' ? lastHash : null
    }

    const countOf = async (table: string): Promise<number> => {
      if (!tables.has(table)) return 0
      const row = (await client.execute(`SELECT count(*) AS n FROM ${table}`)).rows[0]
      return Number(row?.n ?? 0)
    }

    return {
      migrationCount,
      latestMigrationHash,
      rowCounts: {
        notes: await countOf('notes'),
        cards: await countOf('cards'),
        reviewLogs: await countOf('review_logs'),
        studyEpochs: await countOf('study_epochs'),
      },
    }
  } finally {
    client.close()
  }
}

export type CreateSnapshotOptions = {
  dir: string
  dbFile: string
  profileId: ProfileId
  snapshotClass: SnapshotClass
  reason: string
  label?: string | null
  now: number
  protectedSnapshotId?: string | null
}

function uniqueSnapshotId(folder: string, prefix: string): string {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? prefix : `${prefix}-${n}`
    if (!existsSync(join(folder, `${candidate}.db`))) return candidate
  }
}

/** Creates an immutable, verified VACUUM INTO snapshot and runs lazy GFS pruning. */
export async function createSnapshot(options: CreateSnapshotOptions): Promise<SnapshotMeta> {
  const folder = profileSnapshotsDir(options.dir, options.profileId)
  mkdirSync(folder, { recursive: true })
  for (const name of readdirSync(folder)) {
    if (name.startsWith('.tmp-')) safeUnlink(join(folder, name))
  }

  const cleanReason = options.reason.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'snapshot'
  const id = uniqueSnapshotId(folder, `${options.snapshotClass}-${stamp(options.now)}-${cleanReason}`)
  const tmpDb = join(folder, `.tmp-${process.pid}-${id}.db`)
  const finalDb = join(folder, `${id}.db`)
  const finalMeta = join(folder, `${id}.meta.json`)

  const live = connect(options.dbFile)
  try {
    await live.execute({ sql: 'VACUUM INTO ?', args: [tmpDb] })
    const liveStats = await logStats(live)
    const verified = await verifyDatabaseFile(tmpDb)
    if (verified.rowCounts.reviewLogs !== liveStats.count) {
      throw new DataError('Snapshot verification failed: review log count mismatch.')
    }
    const sha256 = sha256File(tmpDb)
    const bytes = statSync(tmpDb).size
    const meta: SnapshotMeta = {
      id,
      profileId: options.profileId,
      class: options.snapshotClass,
      reason: options.reason,
      label: options.label ?? null,
      timestamp: options.now,
      appVersion: APP_VERSION,
      migrationCount: verified.migrationCount,
      latestMigrationHash: verified.latestMigrationHash,
      rowCounts: verified.rowCounts,
      bytes,
      sha256,
    }
    chmodSync(tmpDb, 0o444)
    renameSync(tmpDb, finalDb)
    writeJsonAtomic(finalMeta, meta)
    pruneSnapshots(options.dir, options.profileId, options.protectedSnapshotId ?? null)
    return meta
  } finally {
    live.close()
    safeUnlink(tmpDb)
  }
}

function readMeta(folder: string, id: string): SnapshotMeta | null {
  const metaPath = join(folder, `${id}.meta.json`)
  const dbPath = join(folder, `${id}.db`)
  if (!existsSync(metaPath) || !existsSync(dbPath)) return null
  try {
    const parsed = SnapshotMetaSchema.safeParse(JSON.parse(readFileSync(metaPath, 'utf8')))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function readProfileSnapshots(dir: string, profileId: ProfileId): SnapshotMeta[] {
  const folder = profileSnapshotsDir(dir, profileId)
  if (!existsSync(folder)) return []
  const out: SnapshotMeta[] = []
  for (const name of readdirSync(folder)) {
    if (!name.endsWith('.meta.json') || name.startsWith('.')) continue
    const id = name.slice(0, -'.meta.json'.length)
    const meta = readMeta(folder, id)
    if (meta) out.push(meta)
  }
  return out.sort((a, b) => b.timestamp - a.timestamp || (a.id < b.id ? 1 : -1))
}

/** Whether the study day has its automatic snapshot. One that the user has pinned since still counts. */
export const hasDailySnapshot = (dir: string, profileId: ProfileId, now: number): boolean =>
  readProfileSnapshots(dir, profileId).some((s) => s.reason === DAILY_REASON && studyDayOf(s.timestamp) === studyDayOf(now))

export function totalSnapshotBytes(dir: string): number {
  const root = snapshotsRoot(dir)
  if (!existsSync(root)) return 0
  let total = 0
  for (const entry of readdirSync(root)) {
    const folder = join(root, entry)
    try {
      if (!statSync(folder).isDirectory()) continue
      for (const file of readdirSync(folder)) {
        if (file.endsWith('.db') && !file.startsWith('.')) {
          total += statSync(join(folder, file)).size
        }
      }
    } catch {
      // Skip unreadable entries.
    }
  }
  return total
}

export function listSnapshots(dir: string, profileId: ProfileId): SnapshotList {
  const snapshots = readProfileSnapshots(dir, profileId)
  const totalBytes = totalSnapshotBytes(dir)
  return {
    profileId,
    snapshots,
    totalBytes,
    diskWarning: totalBytes > DISK_WARNING_BYTES,
  }
}

function utcMonthKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7)
}

/** ISO week key YYYY-Www in UTC. */
function isoWeekKey(ms: number): string {
  const d = new Date(ms)
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

/**
 * Lazy GFS pruner (REQ-6308):
 * - Keeps 100% of `pinned` snapshots.
 * - Keeps the latest 10 combined `safety` + `manual` snapshots.
 * - Keeps `7` daily + `4` weekly + `6` monthly `auto` snapshots.
 * - Never deletes `protectedSnapshotId` (e.g. an active Recovery Mode preview).
 */
export function pruneSnapshots(dir: string, profileId: ProfileId, protectedSnapshotId: string | null = null): string[] {
  const all = readProfileSnapshots(dir, profileId)
  const keep = new Set<string>()
  if (protectedSnapshotId) keep.add(protectedSnapshotId)

  for (const s of all) {
    if (s.class === 'pinned') keep.add(s.id)
  }

  const safetyAndManual = all.filter((s) => s.class === 'safety' || s.class === 'manual')
  for (const s of safetyAndManual.slice(0, SAFETY_MANUAL_KEEP)) keep.add(s.id)

  const autos = all.filter((s) => s.class === 'auto')
  const seenDays = new Set<string>()
  const seenWeeks = new Set<string>()
  const seenMonths = new Set<string>()
  for (const s of autos) {
    // The study day, so that a snapshot made after midnight is not taken for the next day's.
    const day = studyDayOf(s.timestamp)
    const week = isoWeekKey(s.timestamp)
    const month = utcMonthKey(s.timestamp)
    let retain = false
    if (seenDays.size < AUTO_DAILY_KEEP && !seenDays.has(day)) {
      seenDays.add(day)
      retain = true
    }
    if (seenWeeks.size < AUTO_WEEKLY_KEEP && !seenWeeks.has(week)) {
      seenWeeks.add(week)
      retain = true
    }
    if (seenMonths.size < AUTO_MONTHLY_KEEP && !seenMonths.has(month)) {
      seenMonths.add(month)
      retain = true
    }
    if (retain) keep.add(s.id)
  }

  const folder = profileSnapshotsDir(dir, profileId)
  const removed: string[] = []
  for (const s of all) {
    if (keep.has(s.id)) continue
    safeUnlink(join(folder, `${s.id}.db`))
    safeUnlink(join(folder, `${s.id}.meta.json`))
    removed.push(s.id)
  }
  return removed
}

export function verifySnapshotIntegrity(dir: string, profileId: ProfileId, snapshotId: string): { dbPath: string; meta: SnapshotMeta } {
  const folder = profileSnapshotsDir(dir, profileId)
  const meta = readMeta(folder, snapshotId)
  if (!meta) throw new DataError('That snapshot could not be found.')
  const dbPath = join(folder, `${snapshotId}.db`)
  const actual = sha256File(dbPath)
  if (actual !== meta.sha256) {
    throw new DataError('Snapshot checksum mismatch: the archive file was altered or damaged.')
  }
  return { dbPath, meta }
}

export function setSnapshotPinned(dir: string, profileId: ProfileId, snapshotId: string, pinned: boolean): SnapshotMeta {
  const folder = profileSnapshotsDir(dir, profileId)
  const { meta } = verifySnapshotIntegrity(dir, profileId, snapshotId)
  const next: SnapshotMeta = { ...meta, class: pinned ? 'pinned' : 'manual' }
  writeJsonAtomic(join(folder, `${snapshotId}.meta.json`), next)
  return next
}

export function deleteSnapshotFile(
  dir: string,
  profileId: ProfileId,
  snapshotId: string,
  confirmId: string,
  protectedSnapshotId: string | null = null,
): void {
  if (confirmId !== snapshotId) throw new DataError('Type the exact snapshot identifier to delete it.')
  if (protectedSnapshotId === snapshotId) throw new DataError('Exit recovery preview before deleting this snapshot.')
  const folder = profileSnapshotsDir(dir, profileId)
  const meta = readMeta(folder, snapshotId)
  if (!meta) throw new DataError('That snapshot could not be found.')
  safeUnlink(join(folder, `${snapshotId}.db`))
  safeUnlink(join(folder, `${snapshotId}.meta.json`))
}
