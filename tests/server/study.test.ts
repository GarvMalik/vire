import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Result } from '~/lib/shared/result'
import { DEFAULT_SETTINGS } from '~/lib/shared/scheduling'
import type { SessionView } from '~/lib/shared/study'
import { closeDb, openFailure, studyDb } from '~/server/db.server'
import * as study from '~/server/study-handlers.server'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-study-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
  // An empty folder means no supplied content, so these tests run on the starter notes.
  vi.stubEnv('VIRE_CONTENT_DIR', dir)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
  await closeDb()
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.data
}
const code = (result: Result<unknown>) => (result.ok ? 'ok' : result.error.code)

const start = async () => unwrap(await study.startSession())
const current = (view: SessionView) => {
  if (!view.current) throw new Error('No current card.')
  return view.current
}
const gradeInput = (view: SessionView) => ({
  sessionId: view.sessionId,
  attemptId: randomUUID(),
  cardId: current(view).id,
  version: current(view).version,
  grade: 3 as const,
  durationMs: 4000,
  answerText: null,
})
const grade = async (view: SessionView) => unwrap(await study.gradeCard({ data: gradeInput(view) }))

const logRows = async (where = '1') => {
  const db = unwrap(await studyDb())
  const result = await db.client.execute(`SELECT count(*) AS n FROM review_logs WHERE ${where}`)
  return Number(result.rows[0]?.n)
}

describe('study server functions', () => {
  it('REQ-001 runs a session: today, start, grade, resume, end', async () => {
    expect(unwrap(await study.getToday()).fresh.fi).toBeGreaterThan(0)
    const view = await start()
    const next = await grade(view)
    expect(next).toMatchObject({ sessionId: view.sessionId, done: 1 })
    expect(await logRows()).toBe(1)
    expect(unwrap(await study.getSession({ data: { sessionId: view.sessionId } })).done).toBe(1)
    expect(unwrap(await study.getToday()).openSessionId).toBe(view.sessionId)
    expect(unwrap(await study.endSession({ data: { sessionId: view.sessionId } }))).toBeNull()
  })

  it('REQ-010 checks an answer against the card', async () => {
    const card = current(await start())
    const right = card.answer.accept[0] ?? card.answer.display
    const checked = unwrap(await study.checkAnswer({ data: { cardId: card.id, text: right } }))
    expect(checked.verdict).toBe(card.answer.accept.length ? 'match' : 'mismatch')
    expect(unwrap(await study.checkAnswer({ data: { cardId: card.id, text: 'zzz' } })).verdict).toBe('mismatch')
  })

  it('edits a card and refuses an old version', async () => {
    const card = current(await start())
    const data = { cardId: card.id, version: card.version, prompt: card.prompt, answer: card.answer }
    expect(unwrap(await study.editCard({ data })).version).toBe(card.version + 1)
    expect(code(await study.editCard({ data }))).toBe('stale_card')
  })

  it('reads and saves settings', async () => {
    expect(unwrap(await study.getSettings())).toEqual(DEFAULT_SETTINGS)
    const changed = { ...DEFAULT_SETTINGS, desiredRetention: 0.85 }
    expect(unwrap(await study.saveSettings({ data: changed }))).toEqual(changed)
    expect(unwrap(await study.getSettings())).toEqual(changed)
  })

  it.each(['getSession', 'checkAnswer', 'gradeCard', 'undoGrade', 'editCard', 'endSession', 'saveSettings'] as const)(
    'REQ-019 %s refuses input that is not in shape',
    async (name) => {
      expect(code(await study[name]({ data: { sessionId: 'x', cardId: 5 } }))).toBe('invalid')
    },
  )

  it('says when a session or card does not exist', async () => {
    const view = await start()
    const sessionId = randomUUID()
    const cardId = randomUUID()
    const card = current(view)
    const results = await Promise.all([
      study.getSession({ data: { sessionId } }),
      study.endSession({ data: { sessionId } }),
      study.undoGrade({ data: { sessionId, attemptId: randomUUID() } }),
      study.checkAnswer({ data: { cardId, text: 'a' } }),
      study.editCard({ data: { cardId, version: 0, prompt: card.prompt, answer: card.answer } }),
      study.gradeCard({ data: { ...gradeInput(view), cardId } }),
    ])
    expect(results.map(code)).toEqual(Array(6).fill('not_found'))
  })

  it('refuses a stale card version without writing', async () => {
    const view = await start()
    expect(code(await study.gradeCard({ data: { ...gradeInput(view), version: current(view).version + 1 } }))).toBe('stale_card')
    expect(await logRows()).toBe(0)
  })

  it('REQ-001 counts a repeated attempt once', async () => {
    const data = gradeInput(await start())
    unwrap(await study.gradeCard({ data }))
    expect(unwrap(await study.gradeCard({ data })).done).toBe(1)
    expect(await logRows()).toBe(1)
  })

  it('REQ-002 takes back one grade when the same undo is sent twice', async () => {
    const two = await grade(await grade(await start()))
    const data = { sessionId: two.sessionId, attemptId: two.lastAttemptId ?? '' }
    expect(unwrap(await study.undoGrade({ data })).done).toBe(1)
    await study.undoGrade({ data })
    expect(await logRows('rolled_back_at IS NOT NULL')).toBe(1)
    expect(unwrap(await study.getSession({ data: { sessionId: two.sessionId } })).done).toBe(1)
  })

  it('refuses to undo a grade the session does not have', async () => {
    const view = await start()
    expect(view.lastAttemptId).toBeNull()
    expect(code(await study.undoGrade({ data: { sessionId: view.sessionId, attemptId: randomUUID() } }))).toBe('not_found')
  })

  it('refuses to undo anything but the newest grade', async () => {
    const one = await grade(await start())
    const two = await grade(one)
    const data = { sessionId: two.sessionId, attemptId: one.lastAttemptId ?? '' }
    expect(code(await study.undoGrade({ data }))).toBe('stale_card')
    expect(await logRows('rolled_back_at IS NOT NULL')).toBe(0)
  })

  it('refuses work on an ended session', async () => {
    const graded = await grade(await start())
    const { sessionId } = graded
    unwrap(await study.endSession({ data: { sessionId } }))
    const results = await Promise.all([
      study.getSession({ data: { sessionId } }),
      study.gradeCard({ data: gradeInput(graded) }),
      study.undoGrade({ data: { sessionId, attemptId: graded.lastAttemptId ?? '' } }),
    ])
    expect(results.map(code)).toEqual(Array(3).fill('session_closed'))
    expect(await logRows('rolled_back_at IS NOT NULL')).toBe(0)
  })
})

describe('opening the database', () => {
  const sql = async (statement: string) => {
    const client = createClient({ url: `file:${join(dir, 'vire.db')}` })
    await client.execute(statement)
    client.close()
  }
  const failure = async () => {
    const result = await study.getToday()
    if (result.ok) throw new Error('expected a failure')
    return result.error
  }

  it('says that Vire is already running, and tries again on the next call', async () => {
    writeFileSync(join(dir, 'vire.lock'), String(process.ppid))
    const error = await failure()
    expect(error.code).toBe('unavailable')
    expect(error.message).toContain('already running on this data folder')
    rmSync(join(dir, 'vire.lock'))
    expect(code(await study.getToday())).toBe('ok')
  })

  it('says that the guard triggers are missing', async () => {
    unwrap(await study.getToday())
    await closeDb()
    await sql('DROP TRIGGER review_logs_no_delete')
    expect((await failure()).message).toContain('review_logs_no_delete')
  })

  it('says that the database is from a newer version', async () => {
    unwrap(await study.getToday())
    await closeDb()
    await sql("INSERT INTO __drizzle_migrations (hash, created_at) VALUES ('later', 99999999999999)")
    expect((await failure()).message).toContain('newer version of Vire')
  })

  it('REQ-019 does not repeat other error text, and says what to do', async () => {
    // A folder in the place of the file: not a failure that src/db has a message for.
    mkdirSync(join(dir, 'vire.db'))
    const error = await failure()
    expect(error.code).toBe('unavailable')
    expect(error.message).toBe(openFailure(new Error('anything'), false))
    expect(error.message).toMatch(/^Vire could not open its data\. Stop Vire .*pnpm db list .*pnpm db restore <file>/)
  })

  it('REQ-020 says that the database is damaged, and how to restore a copy', async () => {
    writeFileSync(join(dir, 'vire.db'), 'not a database, and long enough to be read as a broken header'.repeat(20))
    const error = await failure()
    expect(error.code).toBe('unavailable')
    expect(error.message).toContain('is damaged.')
    expect(error.message).toContain('pnpm db restore')
    expect(error.message).not.toContain('broken header')
  })

  it('shows a DataError as written and names the live commands in live mode', () => {
    const written = Object.assign(new Error('Do this next.'), { name: 'DataError' })
    expect(openFailure(written, true)).toBe('Do this next.')
    expect(openFailure(new Error('/Users/someone/secret'), true)).toMatch(/: pnpm backups shows them, pnpm restore <file> restores one\.$/)
  })

  it('REQ-019 never loads the starter notes in live mode', async () => {
    // A temporary folder and a temporary home: the real data folder cannot be reached from here.
    vi.stubEnv('HOME', dir)
    vi.stubEnv('VIRE_MODE', 'live')
    expect(unwrap(await study.getToday()).nextDueAt).toBeNull()
    expect(unwrap(await studyDb()).dir).toBe(dir)
  })
})
