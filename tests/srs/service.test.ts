import { randomUUID } from 'node:crypto'
import * as fc from 'fast-check'
import { afterAll, describe, expect, it } from 'vitest'
import * as service from '~/db/study-service.server'
import { DAY_MS, studyDayOf } from '~/lib/shared/day'
import type { Grade } from '~/lib/shared/scheduling'
import type { SessionView } from '~/lib/shared/study'
import { at, cardRow, cleanUp, grade, gradeInput, MINUTE, rows, seeded, start, undo, unwrap } from './helpers'

afterAll(cleanUp)

const gradeArb = fc.constantFrom<Grade>(1, 2, 3, 4)
const count = async (db: Parameters<typeof rows>[0], where = '1') =>
  (await rows<{ n: number }>(db, `SELECT count(*) AS n FROM review_logs WHERE ${where}`))[0]!.n

describe('study service', () => {
  it('REQ-001 a grade saves the card and one log row, holding the state before it', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const before = await cardRow(db, view.current!.id)
    const next = await grade(db, view, 3, at(1))
    const [log] = await rows(db, 'SELECT * FROM review_logs')
    for (const key of ['state', 'stability', 'difficulty', 'due_at', 'reps', 'learning_step']) expect(log![key]).toBe(before[key])
    expect(log).toMatchObject({ rating: 3, study_day: '2026-12-01', duration_ms: 4000 })
    expect([next.done, next.lastAttemptId === null, next.current!.id === view.current!.id]).toEqual([1, false, false])
  })

  it('REQ-001 sending the same attempt again counts once, and it is checked before the version', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const input = gradeInput(view, view.current!, 3)
    const results = await Promise.all([service.gradeCard(db, input, at(1)), service.gradeCard(db, input, at(1))])
    expect(results.every((r) => r.ok)).toBe(true)
    unwrap(await service.gradeCard(db, input, at(1, 11)))
    expect(await count(db)).toBe(1)
  })

  it('REQ-001 a grade with an old version is refused', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const card = view.current!
    unwrap(await service.editCard(db, { cardId: card.id, version: card.version, prompt: card.prompt, answer: card.answer }, at(1)))
    const result = await service.gradeCard(db, gradeInput(view, card, 3), at(1))
    expect(result).toMatchObject({ ok: false, error: { code: 'stale_card' } })
    expect(await count(db)).toBe(0)
  })

  it('REQ-001 overlapping writes all succeed, one at a time', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const cards = [view.current!, view.upcoming!]
    const results = await Promise.all([
      ...cards.map((c) => service.gradeCard(db, gradeInput(view, c, 3), at(1))),
      service.saveSettings(db, { ...unwrap(await service.getSettings(db, null, at(1))), theme: 'dark' }, at(1)),
      service.startSession(db, null, at(1)),
    ])
    expect(results.map((r) => r.ok)).toEqual([true, true, true, true])
    expect(await count(db)).toBe(2)
  })

  it('REQ-002 any run of grades and undos returns the exact previous rows', async () => {
    const step = fc.oneof({ weight: 3, arbitrary: gradeArb }, { weight: 2, arbitrary: fc.constant('undo' as const) })
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 14 }), async (steps) => {
        const db = await seeded()
        let now = at(1)
        let view = await start(db, now)
        const stack: { id: string; row: Record<string, unknown> }[] = []
        for (const action of steps) {
          now += MINUTE
          if (action === 'undo') {
            const expected = stack.pop()
            if (!expected) {
              expect(view.lastAttemptId).toBeNull()
              continue
            }
            view = unwrap(await undo(db, view, now))
            expect(view.current!.id).toBe(expected.id)
            expect(await cardRow(db, expected.id)).toEqual(expected.row)
          } else if (view.current) {
            stack.push({ id: view.current.id, row: await cardRow(db, view.current.id) })
            view = await grade(db, view, action, now)
          }
          expect(view.done).toBe(stack.length)
        }
        expect(await count(db, 'rolled_back_at IS NULL')).toBe(stack.length)
        await db.close()
      }),
      { numRuns: 12 },
    )
  })

  it('REQ-002 undo reverses a leech tag, and is refused when the card was graded elsewhere since', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const id = view.current!.id
    await rows(db, `UPDATE cards SET state = 2, schedule_status = 'review', stability = 2, stability_fast = 2, difficulty = 5, reps = 9, misses = 4, last_review_at = ${at(1) - DAY_MS}, due_at = ${at(1)} WHERE id = '${id}'`)
    const before = await cardRow(db, id)
    const current = await start(db, at(1))
    expect(current.current!.id).toBe(id)
    const graded = await grade(db, current, 1, at(1))
    expect(await cardRow(db, id)).toMatchObject({ misses: 5, leech_at: at(1) })
    unwrap(await undo(db, graded, at(1)))
    expect(await cardRow(db, id)).toEqual(before)

    const again = await grade(db, unwrap(await service.getSession(db, { sessionId: view.sessionId }, at(1))), 3, at(1))
    await rows(db, `INSERT INTO review_logs SELECT 'z', card_id, NULL, 'z', rating, slip, state, schedule_status, stability, stability_fast, difficulty, due_at, last_review_at, reps, lapses, scheduled_days, learning_step, misses, leech_at, reviewed_at + 1, study_day, duration_ms, answer_text, weights_id, settings, NULL, epoch_id FROM review_logs WHERE card_id = '${id}' AND rolled_back_at IS NULL`)
    expect(await undo(db, again, at(1))).toMatchObject({ error: { code: 'stale_card' } })
  })

  it('REQ-002 after personal weights change, undo rebuilds the state from the log', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const id = view.current!.id
    await grade(db, view, 4, at(1))
    const later = at(1) + 200 * DAY_MS
    let session = await start(db, later)
    while (session.current!.id !== id) session = await grade(db, session, 3, later)
    const before = await cardRow(db, id)
    const regraded = await grade(db, session, 3, later)
    const [{ createScheduler }, { DEFAULT_SETTINGS }] = [await import('~/lib/srs/scheduler'), await import('~/lib/shared/scheduling')]
    const { DefaultScheduler } = await import('ts-fsrs')
    const weights = [...(await DefaultScheduler({ version: 'FSRS-7' })).config.weights]
    weights[3] = weights[3]! * 1.5
    await rows(db, `INSERT INTO weight_sets (id, model, weights, active, created_at) VALUES ('w', 'FSRS-7', '${JSON.stringify(weights)}', 1, ${later})`)
    unwrap(await undo(db, regraded, later))
    const rebuilt = await cardRow(db, id)
    const personal = await createScheduler({ ...DEFAULT_SETTINGS, weights })
    const expected = personal.replay(id, personal.newState(at(1)), [{ rating: 4, reviewedAt: at(1) }])
    expect(rebuilt.stability).toBe(expected.stability)
    expect(rebuilt.stability).not.toBe(before.stability)
    expect(rebuilt.reps).toBe(1)
  })

  it('REQ-004 one card per note per study day, across due cards, new cards and undo', async () => {
    const action = fc.record({ what: fc.oneof({ weight: 5, arbitrary: gradeArb }, { weight: 2, arbitrary: fc.constant('undo' as const) }, fc.constant('restart' as const)), wait: fc.constantFrom(MINUTE, 15 * MINUTE, DAY_MS, 3 * DAY_MS) })
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 5, maxLength: 30 }), async (actions) => {
        const db = await seeded()
        let now = at(1)
        let view: SessionView = await start(db, now)
        for (const { what, wait } of actions) {
          now += what === 'restart' || !view.current ? wait : MINUTE
          if (what === 'restart' || !view.current || studyDayOf(now) !== view.studyDay) view = await start(db, now)
          else if (what === 'undo') {
            const result = await undo(db, view, now)
            if (result.ok) view = result.data
          } else view = await grade(db, view, what, now)
          if (view.current && view.upcoming) expect(view.upcoming.noteId).not.toBe(view.current.noteId)
        }
        const clashes = await rows(db, `SELECT c.note_id, l.study_day FROM review_logs l JOIN cards c ON c.id = l.card_id WHERE l.rolled_back_at IS NULL GROUP BY 1, 2 HAVING count(DISTINCT l.card_id) > 1`)
        expect(clashes).toEqual([])
        await db.close()
      }),
      { numRuns: 10 },
    )
  })

  it('REQ-001 a session running over 04:00 keeps its study day; starting again after it builds a new one', async () => {
    const db = await seeded(at(2, 3, 50))
    let view = await start(db, at(2, 3, 50))
    expect(view.studyDay).toBe('2026-12-01')
    view = await grade(db, view, 3, at(2, 3, 55))
    view = await grade(db, view, 3, at(2, 4, 5))
    expect(await count(db, `study_day = '2026-12-01'`)).toBe(2)
    const fresh = await start(db, at(2, 4, 10))
    expect([fresh.studyDay, fresh.sessionId === view.sessionId, fresh.done]).toEqual(['2026-12-02', false, 0])
    expect(await service.getSession(db, { sessionId: view.sessionId }, at(2, 4, 11))).toMatchObject({ error: { code: 'session_closed' } })
  })

  it('REQ-001 an idle session from an earlier study day is closed', async () => {
    const db = await seeded()
    const view = await start(db, at(1, 22))
    expect(await service.gradeCard(db, gradeInput(view, view.current!, 3), at(2, 9))).toMatchObject({ error: { code: 'session_closed' } })
    expect(await service.getSession(db, { sessionId: view.sessionId }, at(2, 9))).toMatchObject({ error: { code: 'session_closed' } })
  })

  it('REQ-001 a resumed session is the same one, and learning cards come back before it ends', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    expect((await start(db, at(1, 10, 1))).sessionId).toBe(view.sessionId)
    let now = at(1)
    for (let i = 0; i < 100 && view.current; i++) view = await grade(db, view, 3, (now += 5000))
    // Every note once through both short steps. The 1-day step is already in the review state.
    expect([view.current, view.remaining, view.done]).toEqual([null, 0, 24])
    expect(view.nextDueAt).toBeNull()
    // The other card of each two-card note was held back today, so it is ready at 04:00 tomorrow.
    expect(unwrap(await service.getToday(db, null, now)).nextDueAt).toBe(at(2, 4))
    const again = await start(db, now)
    expect([again.sessionId, again.lastAttemptId]).toEqual([view.sessionId, view.lastAttemptId])
  })

  it('REQ-001 a card in its relearning step comes back early when nothing else is left', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    let now = at(1)
    for (let i = 0; i < 100 && view.current; i++) view = await grade(db, view, 4, (now += 5000))
    const later = at(1) + 40 * DAY_MS
    view = await start(db, later)
    const lapsed = view.current!.id
    view = await grade(db, view, 1, later)
    expect(view.current!.id).not.toBe(lapsed)
    let step = later
    while (view.current && view.current.id !== lapsed) view = await grade(db, view, 4, (step += 1000))
    expect(view.current?.id).toBe(lapsed)
  })

  it('REQ-024 today reports due and new cards, chapters being learned, and the next time', async () => {
    const db = await seeded()
    const empty = unwrap(await service.getToday(db, null, at(1)))
    expect(empty).toMatchObject({ studyDay: '2026-12-01', due: { fi: 0, en: 0 }, fresh: { fi: 8, en: 4 }, estimatedMinutes: 4, openSessionId: null, acquiring: [], nextDueAt: null })
    let view = await start(db, at(1))
    view = await grade(db, view, 3, at(1))
    const after = unwrap(await service.getToday(db, null, at(1)))
    expect(after.openSessionId).toBe(view.sessionId)
    expect(after.acquiring).toMatchObject([{ title: 'Case endings and gradation', settled: 0 }])
    let now = at(1)
    for (let i = 0; i < 100 && view.current; i++) view = await grade(db, view, 4, (now += 5000))
    const done = unwrap(await service.getToday(db, null, now))
    expect([done.due, done.openSessionId]).toEqual([{ fi: 0, en: 0 }, null])
    expect(done.nextDueAt).toBeGreaterThan(now)
  })

  it('REQ-001 bad input, unknown sessions and ended sessions come back as values', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const code = async (r: Promise<{ ok: boolean; error?: { code: string } }>) => (await r).error?.code
    expect(await code(service.gradeCard(db, { ...gradeInput(view, view.current!, 3), attemptId: 'x' }, at(1)))).toBe('invalid')
    expect(await code(service.getSession(db, { sessionId: randomUUID() }, at(1)))).toBe('not_found')
    expect(await code(service.saveSettings(db, { ...unwrap(await service.getSettings(db, null, at(1))), desiredRetention: 0.99 }, at(1)))).toBe('invalid')
    unwrap(await service.endSession(db, { sessionId: view.sessionId }, at(1)))
    expect(await code(service.gradeCard(db, gradeInput(view, view.current!, 3), at(1)))).toBe('session_closed')
  })
})

describe('undo names its attempt', () => {
  it('REQ-002 the same undo sent twice takes back one grade, also when both arrive together', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    view = await grade(db, view, 3, at(1))
    const first = view.lastAttemptId
    view = await grade(db, view, 3, at(1))
    const results = await Promise.all([undo(db, view, at(1)), undo(db, view, at(1))])
    for (const result of [...results, await undo(db, view, at(1, 11))]) expect(unwrap(result)).toMatchObject({ done: 1, lastAttemptId: first })
    expect(await count(db, 'rolled_back_at IS NULL')).toBe(1)
  })

  it('REQ-002 refuses an older attempt, and one from another session or none', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    view = await grade(db, view, 3, at(1))
    const older = view.lastAttemptId!
    await grade(db, view, 3, at(1))
    const ask = (sessionId: string, attemptId: string) => service.undoGrade(db, { sessionId, attemptId }, at(1))
    expect(await ask(view.sessionId, older)).toMatchObject({ error: { code: 'stale_card' } })
    expect(await ask(view.sessionId, randomUUID())).toMatchObject({ error: { code: 'not_found' } })
    unwrap(await service.endSession(db, { sessionId: view.sessionId }, at(1)))
    const other = await start(db, at(2))
    expect(await ask(other.sessionId, older)).toMatchObject({ error: { code: 'not_found' } })
    expect(await count(db, 'rolled_back_at IS NULL')).toBe(2)
  })
})

describe('failure after a saved change', () => {
  const broken = async (db: Parameters<typeof rows>[0], id: string, work: () => Promise<void>) => {
    const [saved] = await rows<{ prompt: string }>(db, `SELECT prompt FROM cards WHERE id = '${id}'`)
    await rows(db, `UPDATE cards SET prompt = '{}' WHERE id = '${id}'`)
    await work()
    await rows(db, `UPDATE cards SET prompt = '${saved!.prompt.replaceAll("'", "''")}' WHERE id = '${id}'`)
  }
  const failed = { ok: false, error: { code: 'internal', message: 'Something went wrong on the server. Try again.' } }

  it('REQ-001 a grade whose view fails can be sent again and counts once', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const input = gradeInput(view, view.current!, 3)
    await broken(db, view.upcoming!.id, async () => expect(await service.gradeCard(db, input, at(1))).toEqual(failed))
    expect(unwrap(await service.gradeCard(db, input, at(1))).done).toBe(1)
  })

  it('REQ-002 an undo whose view fails can be sent again and takes back one grade', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    view = await grade(db, view, 3, at(1))
    const second = view.current!.id
    const graded = await grade(db, view, 3, at(1))
    await broken(db, second, async () => expect(await undo(db, graded, at(1))).toEqual(failed))
    expect(unwrap(await undo(db, graded, at(1))).done).toBe(1)
    expect(await count(db, 'rolled_back_at IS NULL')).toBe(1)
  })
})

describe('order and agreement', () => {
  it('REQ-002 undo takes back the last grade saved, also after the clock has gone back', async () => {
    const db = await seeded()
    let view = await start(db, at(1, 10, 30))
    view = await grade(db, view, 3, at(1, 10, 30))
    const first = view.lastAttemptId
    const second = view.current!.id
    view = await grade(db, view, 3, at(1, 10))
    expect(view.lastAttemptId).not.toBe(first)
    view = unwrap(await undo(db, view, at(1, 10)))
    expect([view.current!.id, view.lastAttemptId]).toEqual([second, first])
  })

  it('REQ-024 today shows the number a review started now would hold', async () => {
    const action = fc.record({
      what: fc.oneof({ weight: 6, arbitrary: gradeArb }, { weight: 1, arbitrary: fc.constant('undo' as const) }),
      wait: fc.constantFrom(5000, 2 * MINUTE, 11 * MINUTE, DAY_MS),
    })
    await fc.assert(
      fc.asyncProperty(fc.array(action, { maxLength: 30 }), async (actions) => {
        const db = await seeded()
        let now = at(1)
        let view: SessionView = await start(db, now)
        for (const { what, wait } of actions) {
          now += wait
          if (!view.current || studyDayOf(now) !== view.studyDay) view = await start(db, now)
          else if (what !== 'undo') view = await grade(db, view, what, now)
          else if (view.lastAttemptId) view = unwrap(await undo(db, view, now))
        }
        const today = unwrap(await service.getToday(db, null, now))
        const review = await start(db, now)
        expect(today.due.fi + today.due.en + today.fresh.fi + today.fresh.en).toBe(review.remaining)
        if (today.openSessionId) expect([today.openSessionId, review.current === null]).toEqual([review.sessionId, false])
        await db.close()
      }),
      { numRuns: 25 },
    )
  })

  it('REQ-024 today offers to continue while cards are coming back', async () => {
    const db = await seeded()
    let view = await start(db, at(1))
    let now = at(1)
    for (let i = 0; i < 12; i++) view = await grade(db, view, 3, (now += 5000))
    const today = unwrap(await service.getToday(db, null, now))
    expect(today.openSessionId).toBe(view.sessionId)
    expect(today.due.fi + today.due.en + today.fresh.fi + today.fresh.en).toBe(view.remaining)
    expect(view.remaining).toBeGreaterThan(0)
  })

  it('REQ-6204 disperses a mature sibling card away from an active sibling due on the same study day', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const targetCard = view.current!
    const siblings = await rows<{ id: string }>(db, `SELECT id FROM cards WHERE note_id = '${targetCard.noteId}' AND id <> '${targetCard.id}'`)
    expect(siblings.length).toBeGreaterThan(0)
    const siblingId = siblings[0]!.id
    const expectedDay = studyDayOf(at(1) + 4 * DAY_MS)
    // Put the active sibling in Review state due on the exact study day that grading targetCard Easy (4d) would land.
    await rows(db, `UPDATE cards SET state = 2, schedule_status = 'review', due_at = ${at(1) + 4 * DAY_MS}, scheduled_days = 4 WHERE id = '${siblingId}'`)
    await grade(db, view, 4, at(1))
    const [updated] = await rows<{ due_at: number; scheduled_days: number }>(db, `SELECT due_at, scheduled_days FROM cards WHERE id = '${targetCard.id}'`)
    expect(studyDayOf(updated!.due_at)).not.toBe(expectedDay)
    expect(updated!.scheduled_days).toBeGreaterThanOrEqual(4)
  })
})
