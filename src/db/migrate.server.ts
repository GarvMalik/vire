/** Migrations and the checks that follow every migration and restore (architecture.md section 3). */
import { existsSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { DataError, explain, UntouchedError } from './errors.server'

export const EXPECTED_TRIGGERS = [
  'review_logs_no_delete',
  'review_logs_no_update',
  'review_logs_no_update_epoch',
  'review_logs_no_reinsert',
  'practice_logs_no_delete',
  'practice_logs_no_update',
  'practice_logs_no_update_epoch',
  'practice_logs_no_reinsert',
  'notes_search_insert',
  'notes_search_update',
  'notes_search_delete',
] as const

export const connect = (file: string): Client => createClient({ url: pathToFileURL(file).href, timeout: 5000 })

/** Mandatory SQLite connection PRAGMAs for every opened live database (REQ-6104). */
export async function configureConnection(client: Client): Promise<void> {
  await client.execute('PRAGMA journal_mode = WAL')
  await client.execute('PRAGMA synchronous = NORMAL')
  await client.execute('PRAGMA foreign_keys = ON')
  await client.execute('PRAGMA busy_timeout = 5000')
}

/**
 * From source the folder is next to this file. In the production build it is found beside the
 * server bundle (.output/server/migrations) or in the repository that the build sits in.
 */
export function migrationsFolder(): string {
  const roots = [dirname(fileURLToPath(import.meta.url)), process.cwd()]
  const candidates = process.env.VIRE_MIGRATIONS_DIR ? [process.env.VIRE_MIGRATIONS_DIR] : []
  for (let dir of roots) {
    for (let up = 0; up < 6; up++, dir = dirname(dir)) candidates.push(join(dir, 'migrations'), join(dir, 'src/db/migrations'))
  }
  const found = candidates.find((c) => existsSync(join(c, 'meta/_journal.json')) && existsSync(join(c, '0001_guards.sql')))
  if (!found) throw new Error('Cannot find the database migrations. Set VIRE_MIGRATIONS_DIR.')
  return resolve(found)
}

const hasTable = async (client: Client, name: string): Promise<boolean> =>
  (await client.execute({ sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", args: [name] })).rows.length > 0

export async function logStats(client: Client): Promise<{ count: number; newest: number | null }> {
  if (!(await hasTable(client, 'review_logs'))) return { count: 0, newest: null }
  const row = (await client.execute('SELECT count(*) AS count, max(reviewed_at) AS newest FROM review_logs')).rows[0]
  return { count: Number(row?.count ?? 0), newest: row?.newest == null ? null : Number(row.newest) }
}

export async function pendingMigrations(client: Client, folder: string): Promise<{ pending: number; hasData: boolean }> {
  const files = readMigrationFiles({ migrationsFolder: folder })
  const applied = (await hasTable(client, '__drizzle_migrations'))
    ? (await client.execute('SELECT created_at FROM __drizzle_migrations')).rows.map((r) => Number(r.created_at))
    : []
  const last = Math.max(0, ...applied)
  if (last > Math.max(...files.map((f) => f.folderMillis))) throw new DataError('This database was made by a newer version of Vire.')
  const tables = await client.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1")
  return { pending: files.filter((f) => f.folderMillis > last).length, hasData: tables.rows.length > 0 }
}

const PRACTICE_TRIGGERS: ReadonlySet<string> = new Set([
  'practice_logs_no_delete',
  'practice_logs_no_update',
  'practice_logs_no_update_epoch',
  'practice_logs_no_reinsert',
])

export async function assertGuards(client: Client): Promise<void> {
  const rows = (await client.execute("SELECT name FROM sqlite_master WHERE type = 'trigger'")).rows
  const names = new Set(rows.map((r) => r.name as string))
  const hasPractice = await hasTable(client, 'practice_logs')
  const required = hasPractice ? EXPECTED_TRIGGERS : EXPECTED_TRIGGERS.filter((t) => !PRACTICE_TRIGGERS.has(t))
  const missing = required.filter((t) => !names.has(t))
  if (missing.length > 0) throw new DataError(`Refusing to start: database triggers are missing (${missing.join(', ')}).`)
}

/** Applies what is pending, then checks the triggers and that no log rows went missing. */
export async function migrateAndCheck(client: Client, folder: string): Promise<void> {
  const before = (await logStats(client)).count
  await migrate(drizzle(client), { migrationsFolder: folder })
  await assertGuards(client)
  const after = (await logStats(client)).count
  if (after < before) throw new DataError(`Refusing to start: ${before - after} review log rows went missing in a migration.`)
}

/**
 * Runs what is pending on a copy first. Migrations commit before their result can be checked, so one
 * that loses rows must be found out before it touches the real database.
 */
export async function rehearseMigration(client: Client, dir: string, folder: string): Promise<void> {
  const file = join(dir, 'rehearsal.db')
  const clear = () => {
    for (const end of ['', '-wal', '-shm', '-journal']) rmSync(`${file}${end}`, { force: true })
  }
  clear()
  try {
    await client.execute({ sql: 'VACUUM INTO ?', args: [file] })
    const copy = connect(file)
    try {
      await migrateAndCheck(copy, folder)
    } catch (caught) {
      const error = explain(caught)
      if (error instanceof UntouchedError) throw error
      const why = error instanceof DataError ? ` ${error.message.replace(/^Refusing to start: /, 'On a copy, ')}` : ''
      throw new UntouchedError(`This version of Vire cannot update your data safely, so it changed nothing.${why} Go back to the version you used before.`)
    } finally {
      copy.close()
    }
  } finally {
    clear()
  }
}
