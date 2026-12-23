import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { openDatabase, type Db } from '~/db/open.server'
import { loadStarter } from '~/db/starter.server'
import * as service from '~/db/study-service.server'
import type { Grade } from '~/lib/shared/scheduling'
import type { SessionView, StudyCard } from '~/lib/shared/study'
import type { Result } from '~/lib/shared/result'

/** Local wall-clock time in December 2026, so that the 04:00 boundary means what it says. */
export const at = (day: number, hour = 10, minute = 0): number => new Date(2026, 11, day, hour, minute).getTime()
export const MINUTE = 60_000

const folders: string[] = []
const open: Db[] = []

/** No supplied content unless a test brings its own, so that there are exactly the starter notes. */
export const NO_CONTENT = join(tmpdir(), 'vire-srs-no-content')
process.env.VIRE_CONTENT_DIR = NO_CONTENT

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vire-srs-'))
  folders.push(dir)
  return dir
}

export async function openTest(dir = tempDir(), now = at(1)): Promise<Db> {
  const db = await openDatabase({ mode: 'test', dir, now })
  open.push(db)
  return db
}

export async function seeded(now = at(1)): Promise<Db> {
  const db = await openTest(tempDir(), now)
  await loadStarter(db, now)
  return db
}

export async function cleanUp(): Promise<void> {
  for (const db of open.splice(0)) await db.close()
  for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.data
}

export const start = async (db: Db, now: number) => unwrap(await service.startSession(db, null, now))

export const gradeInput = (view: { sessionId: string }, card: StudyCard, grade: Grade, attemptId: string = randomUUID()) => ({
  sessionId: view.sessionId,
  attemptId,
  cardId: card.id,
  version: card.version,
  grade,
  durationMs: 4000,
  answerText: null,
})

export async function grade(db: Db, view: SessionView, value: Grade, now: number): Promise<SessionView> {
  if (!view.current) throw new Error('No current card.')
  return unwrap(await service.gradeCard(db, gradeInput(view, view.current, value), now))
}

export const undo = (db: Db, view: SessionView, now: number) =>
  service.undoGrade(db, { sessionId: view.sessionId, attemptId: view.lastAttemptId ?? randomUUID() }, now)

export const rows = <T = Record<string, unknown>>(db: Db, query: string): Promise<T[]> => db.orm.all<T>(sql.raw(query))

/** A card row without its version, which only ever goes up. */
export async function cardRow(db: Db, id: string): Promise<Record<string, unknown>> {
  const [row] = await rows(db, `SELECT * FROM cards WHERE id = '${id}'`)
  return Object.fromEntries(Object.entries(row ?? {}).filter(([key]) => key !== 'version'))
}
