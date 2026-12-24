import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { listBackups, restoreFiles, restoreSteps, reviewsNewerThan } from '~/db/backup.server'
import { liveDataDir, resolveDataDir } from '~/db/datadir.server'
import { explain } from '~/db/errors.server'
import { acquireLock } from '~/db/lock.server'
import { connect, migrationsFolder } from '~/db/migrate.server'
import { listSnapshots, verifySnapshotIntegrity } from '~/db/snapshots.server'
import { DataError, openDatabase, type Db } from '~/db/open.server'
import * as study from '~/db/study-service.server'
import { guard } from '~/db/service.server'
import { loadStarter } from '~/db/starter.server'
import { DAY_MS } from '~/lib/shared/day'
import { at, cleanUp, grade, openTest, rows, seeded, start, tempDir } from './helpers'

afterAll(cleanUp)
afterEach(() => delete process.env.VIRE_MIGRATIONS_DIR)

async function reviewed(n = 2): Promise<Db> {
  const db = await seeded()
  let view = await start(db, at(1))
  for (let i = 0; i < n; i++) view = await grade(db, view, 3, at(1, 10, i))
  return db
}
const logs = async (db: Db) => (await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]!.n
const backups = (dir: string) => readdirSync(join(dir, 'backups')).sort()

/** A copy of the real migrations with one more, as a later version of the app would have. */
function withMigration(statements: string[]): void {
  const folder = join(tempDir(), 'migrations')
  cpSync('src/db/migrations', folder, { recursive: true })
  const journalFile = join(folder, 'meta/_journal.json')
  const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: { idx: number; when: number; tag: string; version: string; breakpoints: boolean }[] }
  const last = journal.entries.at(-1)!
  journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: '0002_test' })
  writeFileSync(journalFile, JSON.stringify(journal))
  writeFileSync(join(folder, '0002_test.sql'), statements.join('\n--> statement-breakpoint\n'))
  process.env.VIRE_MIGRATIONS_DIR = folder
}

describe('review log guards', () => {
  it('REQ-002 refuses delete, every update but rolled_back_at, and INSERT OR REPLACE', async () => {
    const db = await reviewed()
    const [log] = await rows<Record<string, string>>(db, 'SELECT * FROM review_logs LIMIT 1')
    const refused = async (query: string) => expect(rows(db, query)).rejects.toMatchObject({ cause: { message: expect.stringContaining('append-only') as string } })
    await refused('DELETE FROM review_logs')
    const columns = await rows<{ name: string }>(db, 'PRAGMA table_info(review_logs)')
    for (const { name } of columns.filter((c) => c.name !== 'rolled_back_at'))
      await refused(`UPDATE review_logs SET ${name} = CASE WHEN ${name} IS NULL THEN 1 ELSE NULL END WHERE id = '${log!.id}'`)
    const names = columns.map((c) => c.name)
    const insert = (swap: Record<string, string>, rowid = '') =>
      `INSERT OR REPLACE INTO review_logs (${rowid ? 'rowid, ' : ''}${names.join(', ')}) SELECT ${rowid ? `${rowid}, ` : ''}${names.map((n) => swap[n] ?? n).join(', ')} FROM review_logs WHERE id = '${log!.id}'`
    await refused(insert({ rating: '4' }))
    await refused(insert({ id: "'other'" }))
    await refused(insert({ attempt_id: "'other'" }))
    await refused(insert({ id: "'other'", attempt_id: "'other'" }, '1'))
    await rows(db, `UPDATE review_logs SET rolled_back_at = 5 WHERE id = '${log!.id}'`)
    await rows(db, `UPDATE review_logs SET rolled_back_at = NULL WHERE id = '${log!.id}'`)
    expect(await logs(db)).toBe(2)
  })

  it('REQ-012 the search index follows the notes', async () => {
    const db = await seeded()
    const found = async (table: string, q: string) => (await rows(db, `SELECT note_id FROM ${table} WHERE ${table} MATCH '"${q}"'`)).length
    expect(await found('search_words', 'pöytä')).toBe(1)
    expect(await found('search_words', 'poyta')).toBe(0)
    expect(await found('search_parts', 'rrostal')).toBe(1)
    await rows(db, `UPDATE notes SET deleted_at = 1 WHERE lemma = 'kerrostalo'`)
    expect(await found('search_parts', 'rrostal')).toBe(0)
  })
})

describe('R7.1.5 migration 0006', () => {
  it('R7.1.5 fills the search again for items that exist, and changes no item, card or review', async () => {
    // The app as it was before: the migrations up to 0005.
    const folder = join(tempDir(), 'migrations')
    cpSync('src/db/migrations', folder, { recursive: true })
    const journalFile = join(folder, 'meta/_journal.json')
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as { entries: { idx: number }[] }
    writeFileSync(journalFile, JSON.stringify({ ...journal, entries: journal.entries.filter((e) => e.idx <= 5) }))
    process.env.VIRE_MIGRATIONS_DIR = folder
    const old = await openTest(undefined, at(1))
    const mine = '01950000-0000-7000-8000-000000000001'
    const cardId = '01950000-0000-7000-8000-000000000002'
    const logId = '01950000-0000-7000-8000-000000000003'
    await old.client.execute({
      sql: `INSERT INTO notes (id, track, kind, lemma, data, origin, source, licence, review_status, edited_at)
            VALUES (?, 'en', 'word', 'cheerio', '{"detail":{"nuance":"Of a *zebracorn*.","neutralEquivalent":"plain word","region":"british"}}', 'user', 'test', 'not stated', 'needs-review', 7)`,
      args: [mine],
    })
    await old.client.execute({
      sql: `INSERT INTO cards (id, note_id, mode, place, prompt, answer, due_at)
            VALUES (?, ?, 'flip', 0, '{"lang":"en","instruction":"Meaning?","text":"cheerio","cue":null,"gloss":null}', '{"lang":"en","display":"goodbye","accept":["goodbye"],"reject":[],"lemma":null,"features":null,"form":null,"note":null,"examples":[]}', ?)`,
      args: [cardId, mine, at(1)],
    })
    await old.client.execute({
      sql: `INSERT INTO review_logs (id, card_id, attempt_id, rating, state, schedule_status, stability, stability_fast, difficulty, due_at, reps, lapses, scheduled_days, learning_step, misses, reviewed_at, study_day, duration_ms, settings, epoch_id)
            VALUES (?, ?, ?, 3, 0, 'new', 0, 0, 0, ?, 0, 0, 0, 0, 0, ?, '2026-12-01', 1200, '{}', 1)`,
      args: [logId, cardId, logId, at(1), at(1)],
    })
    const found = (db: Db, q: string) => rows(db, `SELECT note_id FROM search_words WHERE search_words MATCH '"${q}"'`)
    expect(await found(old, 'zebracorn')).toEqual([])
    const all = async (db: Db) => ({
      notes: (await rows<Record<string, unknown>>(db, 'SELECT * FROM notes ORDER BY id')).map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'introduced_at')),
      ),
      cards: (await rows<Record<string, unknown>>(db, 'SELECT * FROM cards ORDER BY id')).map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'buried_until_day')),
      ),
      logs: await rows(db, 'SELECT * FROM review_logs ORDER BY rowid'),
    })
    const before = await all(old)
    await old.close()

    delete process.env.VIRE_MIGRATIONS_DIR
    const db = await openTest(old.dir, at(1, 12))
    expect(await all(db)).toEqual(before)
    for (const q of ['zebracorn', 'plain word', 'british']) expect(await found(db, q), q).toEqual([{ note_id: mine }])
    for (const table of ['search_words', 'search_parts'])
      expect(await rows(db, `SELECT count(*) AS n FROM ${table}`)).toEqual(await rows(db, 'SELECT count(*) AS n FROM notes WHERE deleted_at IS NULL'))
  })
})

describe('opening', () => {
  it('REQ-020 takes a verified backup before a pending migration on a filled database', async () => {
    const db = await reviewed()
    await db.close()
    withMigration(['CREATE TABLE extra (x integer);'])
    const again = await openTest(db.dir, at(1, 12))
    expect(backups(db.dir).filter((n) => n.endsWith('-migration.db'))).toHaveLength(1)
    // R7.1.2: and a verified snapshot, which the day's own does not push out.
    const before = listSnapshots(db.dir, db.profileId).snapshots.filter((s) => s.reason === 'pre-migration')
    expect(before.map((s) => s.class)).toEqual(['safety'])
    expect(verifySnapshotIntegrity(db.dir, db.profileId, before[0]!.id).meta.rowCounts.reviewLogs).toBe(2)
    expect(await logs(again)).toBe(2)
  })

  it('REQ-001 refuses to start when a table rebuild has dropped the triggers', async () => {
    const db = await reviewed()
    await db.close()
    withMigration(['CREATE TABLE __new AS SELECT * FROM review_logs;', 'DROP TABLE review_logs;', 'ALTER TABLE __new RENAME TO review_logs;'])
    await expect(openTest(db.dir, at(1, 12))).rejects.toThrow(/triggers are missing.*review_logs_no_delete/)
    // And still refuses on the next start, with nothing pending.
    await expect(openTest(db.dir, at(1, 13))).rejects.toThrow(/triggers are missing/)
  })

  it('REQ-001 refuses to start when a migration loses log rows', async () => {
    const db = await reviewed()
    await db.close()
    const [drop, trigger] = ['DROP TRIGGER review_logs_no_delete;', /CREATE TRIGGER `review_logs_no_delete`[\s\S]*?END;/.exec(readFileSync('src/db/migrations/0001_guards.sql', 'utf8'))![0]]
    withMigration([drop, 'DELETE FROM review_logs;', trigger])
    await expect(openTest(db.dir, at(1, 12))).rejects.toThrow(/changed nothing.*went missing.*Go back to the version you used before/)
    // It was found out on a copy: the real database still has its reviews, and trying again piles up no copies.
    await expect(openTest(db.dir, at(1, 13))).rejects.toThrow(/went missing/)
    expect(backups(db.dir).filter((n) => n.endsWith('-migration.db'))).toHaveLength(0)
    expect(existsSync(join(db.dir, 'rehearsal.db'))).toBe(false)
    delete process.env.VIRE_MIGRATIONS_DIR
    expect(await logs(await openTest(db.dir, at(1, 14)))).toBe(2)
  })

  it('REQ-020 a full disk is named as such, without advice to restore an older copy', async () => {
    const db = await reviewed()
    // The database may not grow by a page more, which SQLite reports as a full disk.
    const full = await db
      .write(at(1, 12), async () => {
        await db.client.execute('PRAGMA max_page_count = 1')
        await db.client.execute("INSERT INTO settings (key, value) VALUES ('big', json_quote(hex(zeroblob(4000000))))")
      })
      .catch((error: unknown) => error)
    expect(full).toBeInstanceOf(DataError)
    expect((full as Error).message).toMatch(/disk is full.*reviews are safe/)
    expect((full as Error).message).not.toMatch(/restore/)
    expect(((await guard('x', () => Promise.reject(full as Error))) as { error: { message: string } }).error.message).toMatch(/disk is full/)
    expect(explain(Object.assign(new Error('no space'), { code: 'ENOSPC' }))).toBeInstanceOf(DataError)
    expect(explain(new Error('wrapped', { cause: Object.assign(new Error('x'), { code: 'SQLITE_FULL' }) }))).toBeInstanceOf(DataError)
    const other = new Error('Failed query: insert ... params: The database or disk is full.')
    expect(explain(other)).toBe(other)
  })

  it('REQ-019 dev and test refuse the real data folder, also through a link or another spelling', () => {
    for (const mode of ['dev', 'test'] as const) {
      expect(() => resolveDataDir(mode, liveDataDir())).toThrow(/real data folder/)
      expect(() => resolveDataDir(mode, join(liveDataDir().toUpperCase(), 'sub'))).toThrow(/real data folder/)
    }
    const link = join(tempDir(), 'link')
    symlinkSync(join(liveDataDir(), '..'), link)
    expect(() => resolveDataDir('dev', join(link, 'Vire'))).toThrow(/real data folder/)
    const saved = process.env.VIRE_DATA_DIR
    delete process.env.VIRE_DATA_DIR
    expect(() => resolveDataDir('test')).toThrow(/needs VIRE_DATA_DIR/)
    for (const name of ['undefined', 'null']) expect(() => resolveDataDir('test', name)).toThrow(/no folder/)
    expect(resolveDataDir('dev')).toBe(join(process.cwd(), '.data-dev'))
    expect(resolveDataDir('live')).toBe(liveDataDir())
    if (saved !== undefined) process.env.VIRE_DATA_DIR = saved
  })

  it('REQ-001 allows one instance per folder and recovers from a dead process', async () => {
    const db = await openTest()
    await expect(openTest(db.dir)).rejects.toThrow(/already running/)
    await db.close()
    const dead = spawnSync(process.execPath, ['-e', '']).pid
    writeFileSync(join(db.dir, 'vire.lock'), String(dead))
    acquireLock(db.dir)()
    writeFileSync(join(db.dir, 'vire.lock'), String(process.ppid))
    expect(() => acquireLock(db.dir)).toThrow(/already running/)
    // A number written by an owner that is gone may belong to another program by now.
    writeFileSync(join(db.dir, 'vire.lock'), `+${process.ppid}`)
    const release = acquireLock(db.dir)
    release()
    const again = acquireLock(db.dir)
    release()
    expect(existsSync(join(db.dir, 'vire.lock'))).toBe(true)
    expect(() => acquireLock(db.dir)).toThrow(/already running/)
    again()
    const closed = tempDir()
    chmodSync(closed, 0o500)
    expect(() => acquireLock(closed)).toThrow(/may not write to its data folder/)
    chmodSync(closed, 0o700)
  })

  it('REQ-001 of several processes started at once after a crash, exactly one gets the folder', async () => {
    const dir = tempDir()
    const script = join(dir, 'take.mts')
    writeFileSync(script, `import { acquireLock } from ${JSON.stringify(join(process.cwd(), 'src/db/lock.server.ts'))}
      const [dir, end] = process.argv.slice(2)
      try { acquireLock(dir); console.log('owner') } catch (error) { console.log(error.name) }
      if (end === 'crash') process.kill(process.pid, 'SIGKILL')
      process.stdin.resume().on('end', () => process.exit())`)
    const take = (end = '') => spawn(process.execPath, ['--import', 'tsx', script, dir, end], { stdio: ['pipe', 'pipe', 'inherit'] })
    const said = (child: ReturnType<typeof take>) => new Promise<string>((done) => child.stdout.once('data', (d: Buffer) => done(d.toString().trim())))
    const crashed = take('crash')
    const [first] = await Promise.all([said(crashed), new Promise((done) => crashed.once('close', done))])
    expect(first).toBe('owner')
    expect(existsSync(join(dir, 'vire.lock'))).toBe(true)
    const children = [take(), take(), take()]
    expect((await Promise.all(children.map(said))).sort()).toEqual(['DataError', 'DataError', 'owner'])
    await Promise.all(children.map((c) => new Promise((done) => c.once('close', done) && c.stdin.end())))
  })

  it('REQ-001 the live database refuses the starter notes', async () => {
    await expect(loadStarter({ mode: 'live' } as Db, at(1))).rejects.toThrow(/never loaded/)
  })
})

describe('backup and restore', () => {
  it('REQ-020 a backup taken with writes still in the WAL holds them all', async () => {
    const db = await reviewed(3)
    expect(existsSync(join(db.dir, 'vire.db-wal'))).toBe(true)
    const file = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 11))
    const copy = connect(file)
    expect((await copy.execute('SELECT count(*) AS n FROM review_logs')).rows[0]!.n).toBe(3)
    copy.close()
  })

  it('REQ-020 counts the reviews a restore would take away, also when the clock was set back', async () => {
    const db = await reviewed(1)
    const file = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 12))
    const view = await start(db, at(1, 8))
    await grade(db, view, 3, at(1, 8, 1))
    expect(await reviewsNewerThan(db.dir, file)).toBe(1)
  })

  it('REQ-020 clears away a half-made copy that a killed process left', async () => {
    const db = await reviewed(1)
    const left = join(db.dir, 'backups', '.tmp-1-x.db')
    writeFileSync(left, 'half')
    await db.backup({ kind: 'change', reason: 'manual' }, at(1, 12))
    expect(existsSync(left)).toBe(false)
  })

  it('REQ-020 restores over a leftover WAL, after saying how many reviews are newer', async () => {
    const db = await reviewed(1)
    const file = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 10, 0))
    let view = await start(db, at(1, 10, 30))
    view = await grade(db, view, 3, at(1, 10, 31))
    await grade(db, view, 3, at(1, 10, 32))
    expect(await reviewsNewerThan(db.dir, file)).toBe(2)

    // A crashed process leaves its WAL behind. Keep one to put next to the database.
    const leftover = join(tempDir(), 'wal')
    copyFileSync(join(db.dir, 'vire.db-wal'), leftover)
    await db.close()
    copyFileSync(leftover, join(db.dir, 'vire.db-wal'))
    const again = await openTest(db.dir, at(1, 11))
    await again.restore(file, at(1, 11))
    expect(await logs(again)).toBe(1)
    expect(backups(db.dir).some((n) => n.endsWith('-restore.db'))).toBe(true)
    expect(backups(db.dir).some((n) => n.startsWith('replaced-'))).toBe(true)
    await grade(again, await start(again, at(1, 12)), 3, at(1, 12))
    expect(await logs(again)).toBe(2)
  })

  it('REQ-020 restores a damaged database, and leaves it alone when the copy is bad', async () => {
    const db = await reviewed()
    const file = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 11))
    const bad = join(tempDir(), 'bad.db')
    writeFileSync(bad, 'not a database')
    await expect(db.restore(bad, at(1, 11))).rejects.toThrow()
    expect(await logs(db)).toBe(2)
    await db.close()
    writeFileSync(join(db.dir, 'vire.db'), 'damaged')
    appendFileSync(join(db.dir, 'vire.db'), 'x'.repeat(5000))
    await restoreFiles(db.dir, file, migrationsFolder(), at(1, 12))
    expect(await logs(await openTest(db.dir, at(1, 12)))).toBe(2)
  })

  it('REQ-020 backs up once per study day, before the first write, and keeps 14 days and 90 days of changes', async () => {
    const db = await seeded()
    await db.backup({ kind: 'change', reason: 'import' }, at(1))
    for (let day = 2; day <= 17; day++) await db.write(at(day), () => Promise.resolve())
    const daily = backups(db.dir).filter((n) => n.startsWith('daily-'))
    expect([daily.length, daily[0], daily.at(-1)]).toEqual([14, 'daily-2026-12-04.db', 'daily-2026-12-17.db'])
    expect(backups(db.dir).filter((n) => n.startsWith('change-'))).toHaveLength(1)
    await db.backup({ kind: 'change', reason: 'weights' }, at(1) + 91 * DAY_MS)
    expect(backups(db.dir).filter((n) => n.startsWith('change-'))).toEqual([expect.stringContaining('-weights') as string])
    expect((await listBackups(db.dir)).length).toBeGreaterThan(14)
  })
})

const removeDatabase = (dir: string) => {
  for (const end of ['', '-wal', '-shm']) rmSync(join(dir, `vire.db${end}`), { force: true })
}
/** Every copy and how many reviews it holds. */
const held = async (dir: string) => Object.fromEntries((await listBackups(dir)).map((b) => [b.name, b.reviews]))
const refusal = async (dir: string, now = at(1, 12)) => {
  const error: unknown = await openTest(dir, now).then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(DataError)
  expect((error as DataError).name).toBe('DataError')
  return (error as DataError).message
}

describe('a missing or damaged database', () => {
  it('REQ-020 a missing database is not replaced by an empty one, and the copies stay', async () => {
    const db = await reviewed(4)
    await db.close()
    const before = await held(db.dir)
    removeDatabase(db.dir)
    const message = await refusal(db.dir)
    expect(message).toContain('with 4 reviews')
    expect(message).toContain('`pnpm db list`')
    expect(message).toContain('`pnpm db restore <file>`')
    expect(message.replaceAll(db.dir, '')).not.toContain('/Users')
    expect(await held(db.dir)).toEqual(before)
    expect(existsSync(join(db.dir, 'vire.db'))).toBe(false)
    // An empty file is as good as none.
    writeFileSync(join(db.dir, 'vire.db'), '')
    expect(await refusal(db.dir)).toContain('will not start empty')
    await restoreFiles(db.dir, 'start.db', migrationsFolder(), at(1, 13))
    expect(await logs(await openTest(db.dir, at(1, 14)))).toBe(4)
  })

  it('REQ-020 a damaged database is refused with the next step', async () => {
    const db = await reviewed()
    await db.close()
    removeDatabase(db.dir)
    writeFileSync(join(db.dir, 'vire.db'), 'damaged'.repeat(2000))
    const message = await refusal(db.dir)
    expect(message).toMatch(/is damaged\. The newest copy is .*\.db, with 2 reviews\. Run `pnpm db list`/)
  })

  it('REQ-020 a copy is never replaced by one with fewer reviews', async () => {
    const db = await reviewed(1)
    const small = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 11))
    let view = await start(db, at(1, 11))
    view = await grade(db, view, 3, at(1, 11))
    await grade(db, view, 3, at(1, 11))
    await db.close(at(1, 11))
    await restoreFiles(db.dir, small, migrationsFolder(), at(1, 12))
    expect((await held(db.dir))['start.db']).toBe(3)
    await openTest(db.dir, at(1, 13))
    const copies = await held(db.dir)
    expect(copies['start.db']).toBe(1)
    expect(Object.entries(copies).filter(([name, n]) => name.endsWith('-kept.db') && n === 3)).toHaveLength(1)
  })

  it('REQ-020 closing refreshes the start copy, only after a write', async () => {
    const db = await reviewed(2)
    expect((await held(db.dir))['start.db']).toBe(0)
    await Promise.all([db.close(at(1, 11)), db.close(at(1, 11))])
    expect((await held(db.dir))['start.db']).toBe(2)
    const again = await openTest(db.dir, at(1, 12))
    const stamp = statSync(join(db.dir, 'backups/start.db')).mtimeMs
    await new Promise((r) => setTimeout(r, 20))
    await again.close(at(1, 13))
    expect(statSync(join(db.dir, 'backups/start.db')).mtimeMs).toBe(stamp)
  })

  it('REQ-020 a restore killed between any two steps leaves the old files or the new ones', async () => {
    let steps = 1
    for (let done = 0; done <= steps; done++) {
      const db = await reviewed(1)
      const small = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 11))
      let view = await start(db, at(1, 11))
      view = await grade(db, view, 3, at(1, 11))
      await grade(db, view, 3, at(1, 11))
      // Keep a write-ahead log beside the database, as a killed process would.
      const wal = join(tempDir(), 'wal')
      copyFileSync(join(db.dir, 'vire.db-wal'), wal)
      await db.close(at(1, 11))
      copyFileSync(wal, join(db.dir, 'vire.db-wal'))

      const all = await restoreSteps(db.dir, small, migrationsFolder(), at(1, 12))
      steps = all.length
      for (const step of all.slice(0, done)) await step()
      const after = await openTest(db.dir, at(1, 13))
      expect([done, await logs(after)]).toEqual([done, done === steps ? 1 : 3])
      expect(existsSync(join(db.dir, '.restore-state.json'))).toBe(false)
      await after.close()
    }
    expect(steps).toBeGreaterThan(8)
  })

  it('REQ-020 with only replaced files left, names one that can be restored', async () => {
    const db = await reviewed(2)
    const copy = await db.backup({ kind: 'change', reason: 'manual' }, at(1, 11))
    await db.close(at(1, 11))
    await restoreFiles(db.dir, copy, migrationsFolder(), at(1, 12))
    for (const name of backups(db.dir).filter((n) => n.endsWith('.db'))) rmSync(join(db.dir, 'backups', name))
    removeDatabase(db.dir)
    const name = /copy is (\S+vire\.db),/.exec(await refusal(db.dir))![1]!
    await restoreFiles(db.dir, name, migrationsFolder(), at(1, 14))
    expect(await logs(await openTest(db.dir, at(1, 15)))).toBe(2)
  })

  it('REQ-6104 configures WAL, synchronous NORMAL, foreign keys, and busy_timeout=5000 on open and cleans .scratch', async () => {
    const dir = tempDir()
    mkdirSync(join(dir, '.scratch/stale'), { recursive: true })
    writeFileSync(join(dir, '.scratch/stale/preview.db'), 'x')
    const db = await openTest(dir, at(1))
    expect(existsSync(join(dir, '.scratch'))).toBe(false)
    const journal = (await db.client.execute('PRAGMA journal_mode')).rows[0]?.journal_mode
    const sync = Number((await db.client.execute('PRAGMA synchronous')).rows[0]?.synchronous)
    const fk = Number((await db.client.execute('PRAGMA foreign_keys')).rows[0]?.foreign_keys)
    const busy = Number((await db.client.execute('PRAGMA busy_timeout')).rows[0]?.timeout)
    expect(journal).toBe('wal')
    expect(sync).toBe(1) // NORMAL
    expect(fk).toBe(1)
    expect(busy).toBe(5000)
    mkdirSync(join(dir, '.scratch/on-close'), { recursive: true })
    await db.close(at(1, 11))
    expect(existsSync(join(dir, '.scratch'))).toBe(false)
  })

  it('REQ-6106 B11 cleans orphaned .restore-state.json.tmp on startup recovery', async () => {
    const db = await reviewed(1)
    await db.close(at(1, 11))
    const tmpMarker = join(db.dir, '.restore-state.json.tmp')
    writeFileSync(tmpMarker, '{"phase":"moving"')
    expect(existsSync(tmpMarker)).toBe(true)
    const reopened = await openTest(db.dir, at(1, 12))
    expect(existsSync(tmpMarker)).toBe(false)
    await reopened.close()
  })

  it('REQ-6106 B7 surfaces a content sync failure warning on Db and getToday instead of only logging', async () => {
    const dir = tempDir()
    const badContent = join(tempDir(), 'bad-content')
    mkdirSync(badContent, { recursive: true })
    writeFileSync(join(badContent, 'manifest.json'), '{not valid json')
    const db = await openDatabase({ mode: 'test', dir, now: at(1), contentDir: badContent })
    try {
      expect(db.contentSyncWarning).toBeTruthy()
      const today = await study.getToday(db, null, at(1))
      expect(today.ok).toBe(true)
      if (today.ok) expect(today.data.contentSyncWarning).toBeTruthy()
    } finally {
      await db.close()
    }
  })
})
