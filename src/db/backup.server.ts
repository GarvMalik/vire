/** Verified copies and restore (REQ-020). The live file is never copied directly. */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import type { Client } from '@libsql/client'
import { DAY_MS, studyDayOf } from '../lib/shared/day'
import { DataError, explain } from './errors.server'
import { configureConnection, connect, logStats, migrateAndCheck, pendingMigrations } from './migrate.server'

export const DAILY_KEPT = 14
export const CHANGE_KEPT_DAYS = 90
export const DB_FILE = 'vire.db'
const DB_FILES = [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`]

/** `daily`: once a study day. `start`: the latest start of the app. `change`: before anything that rewrites data. */
export type BackupKind = { kind: 'daily' } | { kind: 'start' } | { kind: 'change'; reason: 'migration' | 'restore' | 'import' | 'weights' | 'due-dates' | 'content' | 'manual' }
export type BackupInfo = { name: string; path: string; createdAt: number; reviews: number; newestReview: number | null }

export const backupsDir = (dir: string): string => join(dir, 'backups')
const stamp = (now: number): string => new Date(now).toISOString().replace(/[:.]/g, '-')
const unstamp = (text: string): number => Date.parse(text.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z/, 'T$1:$2:$3.$4Z'))
const STAMPED = /^(?:change|replaced)-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)/

async function inspect(file: string): Promise<{ count: number; newest: number | null }> {
  const copy = connect(file)
  try {
    const check = (await copy.execute('PRAGMA integrity_check')).rows
    if (check.length !== 1 || check[0]?.integrity_check !== 'ok') throw new Error(`Integrity check failed: ${basename(file)}`)
    return await logStats(copy)
  } finally {
    copy.close()
  }
}

function freeName(folder: string, base: string): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${base}.db` : `${base}-${n}.db`
    if (!existsSync(join(folder, name))) return name
  }
}

/** True if `target` holds more reviews than `count`, or cannot be read to find out. */
async function isRicher(target: string, count: number): Promise<boolean> {
  let old: Client | undefined
  try {
    old = connect(target)
    return (await logStats(old)).count > count
  } catch {
    return true
  } finally {
    old?.close()
  }
}

/** VACUUM INTO a temporary name, check the copy, then rename. Call with no write in progress. */
export async function makeBackup(dir: string, what: BackupKind, now: number, dbFile: string = join(dir, DB_FILE)): Promise<string> {
  const folder = backupsDir(dir)
  mkdirSync(folder, { recursive: true })
  // Left behind if the process was killed while copying. The caller holds the lock, so none is in use.
  for (const name of readdirSync(folder)) if (name.startsWith('.tmp-')) rmSync(join(folder, name), { force: true })
  const tmp = join(folder, `.tmp-${process.pid}-${stamp(now)}.db`)
  // A connection of its own: VACUUM refuses to run on one with an unfinished statement.
  const client = connect(dbFile)
  try {
    await client.execute({ sql: 'VACUUM INTO ?', args: [tmp] })
    const [copy, live] = [await inspect(tmp), await logStats(client)]
    if (copy.count !== live.count || copy.newest !== live.newest) throw new Error('The backup does not match the live database.')
    const name =
      what.kind === 'daily' ? `daily-${studyDayOf(now)}.db`
      : what.kind === 'start' ? 'start.db'
      : freeName(folder, `change-${stamp(now)}-${what.reason}`)
    const target = join(folder, name)
    // A copy is never replaced by one with fewer reviews: the richer one is kept under a name of its own.
    if (existsSync(target) && (await isRicher(target, copy.count)))
      renameSync(target, join(folder, freeName(folder, `change-${stamp(now)}-kept`)))
    renameSync(tmp, target)
    prune(folder, now)
    return join(folder, name)
  } finally {
    client.close()
    rmSync(tmp, { force: true })
  }
}

export const hasDailyBackup = (dir: string, now: number): boolean => existsSync(join(backupsDir(dir), `daily-${studyDayOf(now)}.db`))

/** Keeps the last 14 daily copies and every pre-change copy from the last 90 days. */
function prune(folder: string, now: number): void {
  const names = readdirSync(folder)
  const old = names.filter((n) => {
    const match = STAMPED.exec(n)
    return match?.[1] !== undefined && unstamp(match[1]) < now - CHANGE_KEPT_DAYS * DAY_MS
  })
  const daily = names.filter((n) => /^daily-\d{4}-\d\d-\d\d\.db$/.test(n)).sort()
  for (const n of [...old, ...daily.slice(0, -DAILY_KEPT)]) rmSync(join(folder, n), { recursive: true, force: true })
}

/** Every file that may hold a copy, as a path relative to the backups folder. */
function copyNames(dir: string): string[] {
  const folder = backupsDir(dir)
  if (!existsSync(folder)) return []
  return readdirSync(folder).flatMap((n) => {
    if (n.startsWith('.')) return []
    if (n.endsWith('.db')) return [n]
    return n.startsWith('replaced-') && existsSync(join(folder, n, DB_FILE)) ? [`${n}/${DB_FILE}`] : []
  })
}

/** Whether there is anything a missing database could be restored from. */
export const hasCopies = (dir: string): boolean => existsSync(join(dir, INCOMING)) || copyNames(dir).length > 0

export async function listBackups(dir: string): Promise<BackupInfo[]> {
  const out: BackupInfo[] = []
  for (const name of copyNames(dir)) {
    const path = join(backupsDir(dir), name)
    let copy: Client | undefined
    try {
      copy = connect(path)
      const { count, newest } = await logStats(copy)
      out.push({ name, path, createdAt: statSync(path).mtimeMs, reviews: count, newestReview: newest })
    } catch {
      // Not a readable database, so it is not offered.
    } finally {
      copy?.close()
    }
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
}

/** The copy to offer first: the one whose reviews are the latest. */
export async function newestCopy(dir: string): Promise<BackupInfo | undefined> {
  const all = await listBackups(dir)
  return all.sort((a, b) => (b.newestReview ?? -1) - (a.newestReview ?? -1) || b.reviews - a.reviews || b.createdAt - a.createdAt)[0]
}

/** A name as `list` shows it, or any path. */
export function backupPath(dir: string, file: string): string {
  const inFolder = join(backupsDir(dir), file)
  const path = !isAbsolute(file) && existsSync(inFolder) ? inFolder : resolve(file)
  if (!existsSync(path)) throw new Error(`No such backup: ${basename(file)}`)
  return path
}

/** How many reviews in the live database are not in the copy, whatever the clock said. Null if the live one cannot be read. */
export async function reviewsNewerThan(dir: string, file: string, liveFile: string = join(dir, DB_FILE)): Promise<number | null> {
  const source = backupPath(dir, file)
  await inspect(source)
  if (!existsSync(liveFile)) return 0
  let live: Client | undefined
  try {
    live = connect(liveFile)
    await live.execute({ sql: 'ATTACH DATABASE ? AS saved', args: [source] })
    const row = (await live.execute('SELECT count(*) AS n FROM main.review_logs WHERE id NOT IN (SELECT id FROM saved.review_logs)')).rows[0]
    return Number(row?.n ?? 0)
  } catch {
    return null
  } finally {
    live?.close()
  }
}

/*
 * Restoring is a series of steps, and the process can die between any two. A marker file says how
 * far it got, so that the next start can put the old files back:
 *   'moving':  the old files are partly in the data folder and partly in `aside`. Move them back.
 *   'placing': all old files are in `aside`, and what is in the data folder is the copy. Remove it.
 * Without a marker the old database has not been touched.
 */
const INCOMING = '.restore-incoming.db'
const MARKER = '.restore-state.json'
type Marker = { phase: 'moving' | 'placing'; aside: string }

function writeMarker(dir: string, marker: Marker): void {
  const tmp = join(dir, `${MARKER}.tmp`)
  writeFileSync(tmp, JSON.stringify(marker), { flush: true })
  renameSync(tmp, join(dir, MARKER))
}

function move(name: string, from: string, to: string): void {
  mkdirSync(to, { recursive: true })
  if (existsSync(join(from, name))) renameSync(join(from, name), join(to, name))
}

const hasDatabase = (dir: string): boolean => existsSync(join(dir, DB_FILE)) && statSync(join(dir, DB_FILE)).size > 0

/** Undoes a restore that did not finish. Call with the lock held, before the database is opened. */
export function recoverRestore(dir: string): void {
  // B11: clean up any leftover temporary marker file from a killed restore step.
  rmSync(join(dir, `${MARKER}.tmp`), { force: true })
  const file = join(dir, MARKER)
  if (!existsSync(file)) {
    if (hasDatabase(dir)) rmSync(join(dir, INCOMING), { force: true })
    return
  }
  const marker = JSON.parse(readFileSync(file, 'utf8')) as Marker
  const aside = join(backupsDir(dir), basename(marker.aside))
  if (marker.phase === 'placing') {
    for (const name of DB_FILES) rmSync(join(dir, name), { force: true })
    writeMarker(dir, { ...marker, phase: 'moving' })
  }
  for (const name of DB_FILES) move(name, aside, dir)
  rmSync(join(dir, INCOMING), { force: true })
  rmSync(file, { force: true })
}

/** The steps of a restore in order, after checking the source. Exported so that tests can stop between any two. */
export async function restoreSteps(dir: string, file: string, folder: string, now: number): Promise<(() => void | Promise<void>)[]> {
  const source = backupPath(dir, file)
  const expected = await inspect(source)
  const probe = connect(source)
  try {
    const { hasData } = await pendingMigrations(probe, folder)
    if (!hasData) throw new DataError('That file is not a Vire database.')
  } finally {
    probe.close()
  }

  const incoming = join(dir, INCOMING)
  const liveFile = join(dir, DB_FILE)
  const aside = `replaced-${stamp(now)}`
  const asideDir = join(backupsDir(dir), aside)

  return [
    // Taken first, so that pruning during the next step cannot remove the source. VACUUM INTO also
    // takes in a write-ahead log that lies beside the source, as it does beside replaced files.
    async () => {
      rmSync(incoming, { force: true })
      const from = connect(source)
      try {
        await from.execute({ sql: 'VACUUM INTO ?', args: [incoming] })
      } finally {
        from.close()
      }
    },
    async () => {
      if (!hasDatabase(dir)) return
      try {
        await makeBackup(dir, { kind: 'change', reason: 'restore' }, now)
      } catch {
        // A damaged database cannot be copied. Its files are moved aside below, so nothing is lost.
      }
    },
    () => writeMarker(dir, { phase: 'moving', aside }),
    ...DB_FILES.map((name) => () => move(name, dir, asideDir)),
    () => writeMarker(dir, { phase: 'placing', aside }),
    () => renameSync(incoming, liveFile),
    async () => {
      const restored = connect(liveFile)
      try {
        await configureConnection(restored)
        await migrateAndCheck(restored, folder)
        if ((await logStats(restored)).count !== expected.count) throw new DataError('The restored database has lost review log rows.')
      } finally {
        restored.close()
      }
    },
    () => rmSync(join(dir, MARKER), { force: true }),
  ]
}

/**
 * Replaces the database with a copy. The caller holds the lock and has closed every connection.
 * The replaced files are kept in the backups folder. If the copy cannot be used, they are put back.
 */
export async function restoreFiles(dir: string, file: string, folder: string, now: number): Promise<void> {
  recoverRestore(dir)
  const steps = await restoreSteps(dir, file, folder, now)
  try {
    for (const step of steps) await step()
  } catch (error) {
    recoverRestore(dir)
    throw explain(error)
  }
}
