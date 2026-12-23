/** REQ-007: slip or gap, the corrected answer, and what undo does after them. */
import { randomUUID } from 'node:crypto'
import * as fc from 'fast-check'
import { afterAll, describe, expect, it } from 'vitest'
import type { Db } from '~/db/open.server'
import { getCard, toCard } from '~/db/repo.server'
import { schedulerFor } from '~/db/service.server'
import * as service from '~/db/study-service.server'
import { Grade } from '~/lib/shared/scheduling'
import type { SessionView } from '~/lib/shared/study'
import { pick } from '~/lib/srs/scheduler'
import { isMiss, summarise } from '~/lib/srs/stage'
import { at, cardRow, cleanUp, gradeInput, grade, rows, seeded, start, undo, unwrap } from './helpers'
import { studying } from './phase4-helpers'
import { studyDayOf } from '~/lib/shared/day'

afterAll(cleanUp)

/** A typed card in the review state, shown again weeks later. */
async function typedReview() {
  const { db } = await studying()
  // Only the typed cards, so that the first one is known.
  await rows(db, `UPDATE cards SET suspended_at = 1 WHERE mode <> 'typed'`)
  const opening = await start(db, at(1))
  const id = opening.current!.id
  await grade(db, opening, 4, at(1))
  await rows(db, `UPDATE cards SET suspended_at = 1 WHERE id <> '${id}'`)
  await rows(db, `UPDATE cards SET due_at = ${at(28)} WHERE id = '${id}'`)
  const view = await start(db, at(28))
  expect(view.current?.id).toBe(id)
  return { db, view, id }
}

async function answer(db: Db, view: SessionView, value: Grade, text: string | null, now: number) {
  const input = { ...gradeInput(view, view.current!, value), answerText: text }
  return { view: unwrap(await service.gradeCard(db, input, now)), attemptId: input.attemptId }
}

const check = (card: { accept: string[] }, typed: string) => ({
  verdict: card.accept.includes(typed) ? ('match' as const) : ('mismatch' as const),
  matched: null,
  reason: card.accept.includes(typed) ? null : 'no',
  comparison: card.accept.includes(typed) ? null : { typed: [], expected: [], kind: 'ending' as const, label: null },
})

const logs = (db: Db, id: string) =>
  rows<{ rating: number; slip: number; rolled_back_at: number | null; attempt_id: string }>(db, `SELECT * FROM review_logs WHERE card_id = '${id}' ORDER BY rowid`)

describe('slip or gap', () => {
  it('REQ-007 a slip replaces the Again by a Hard that counts as a miss and not as a recall, and Z gives back the state before', async () => {
    const { db, view, id } = await typedReview()
    const before = await cardRow(db, id)
    const missed = await answer(db, view, 1, 'talo', at(28, 10, 1))
    const input = { sessionId: view.sessionId, attemptId: missed.attemptId, cause: 'slip' as const, replacementId: randomUUID() }
    const done = unwrap(await service.chooseCause(db, input, at(28, 10, 2)))
    expect([done.attemptId, done.session.lastAttemptId]).toEqual([input.replacementId, input.replacementId])
    const after = await cardRow(db, id)
    expect([after.state, after.misses, after.success_days]).toEqual([2, 1, before.success_days])
    expect((await logs(db, id)).map((l) => [l.rating, l.slip, l.rolled_back_at !== null])).toEqual([
      [4, 0, false],
      [1, 0, true],
      [2, 1, false],
    ])

    // Sent again: nothing changes.
    expect(unwrap(await service.chooseCause(db, input, at(28, 10, 3))).attemptId).toBe(input.replacementId)
    expect([await cardRow(db, id), (await logs(db, id)).length]).toEqual([after, 3])

    unwrap(await undo(db, done.session, at(28, 10, 4)))
    expect(await cardRow(db, id)).toEqual(before)
    // Also after Z, the same request brings nothing back.
    unwrap(await service.chooseCause(db, input, at(28, 10, 5)))
    expect(await cardRow(db, id)).toEqual(before)
  })

  it('REQ-007 a gap, and a slip on a card with nothing typed, are only recorded', async () => {
    const { db, view, id } = await typedReview()
    const missed = await answer(db, view, 1, 'talo', at(28, 10, 1))
    const after = await cardRow(db, id)
    const input = { sessionId: view.sessionId, attemptId: missed.attemptId, replacementId: randomUUID() }
    expect(unwrap(await service.chooseCause(db, { ...input, cause: 'gap' }, at(28, 10, 2))).attemptId).toBe(missed.attemptId)
    expect(await cardRow(db, id)).toEqual(after)
    expect(await rows(db, 'SELECT cause, retry_text FROM remediations')).toEqual([{ cause: 'gap', retry_text: null }])

    for (const mode of ['flip', 'upgrade']) {
      await rows(db, `UPDATE cards SET mode = '${mode}' WHERE id = '${id}'`)
      expect(unwrap(await service.chooseCause(db, { ...input, cause: 'slip' }, at(28, 10, 3))).attemptId).toBe(missed.attemptId)
    }
    expect((await logs(db, id)).length).toBe(2)
  })

  it('REQ-007 refuses a slip once the Again is no longer the newest grade of the session', async () => {
    const { db } = await studying()
    let view = await start(db, at(1))
    const missed = await answer(db, view, 1, 'x', at(1))
    view = await grade(db, missed.view, 3, at(1, 10, 1))
    // The first card was a flip card, so that the rule under test is the order, not the mode.
    await rows(db, `UPDATE cards SET mode = 'typed' WHERE id IN (SELECT card_id FROM review_logs WHERE attempt_id = '${missed.attemptId}')`)
    const refused = await service.chooseCause(db, { sessionId: view.sessionId, attemptId: missed.attemptId, cause: 'slip', replacementId: randomUUID() }, at(1, 10, 2))
    expect(refused.ok ? null : refused.error.code).toBe('stale_card')
    expect((await rows(db, 'SELECT id FROM review_logs WHERE rolled_back_at IS NOT NULL')).length).toBe(0)
  })

  it('REQ-007 records the corrected answer once and never touches the schedule', async () => {
    const { db, view, id } = await typedReview()
    const missed = await answer(db, view, 1, 'talo', at(28, 10, 1))
    const after = await cardRow(db, id)
    const right = (await rows<{ a: string }>(db, `SELECT json_extract(answer, '$.accept[0]') AS a FROM cards WHERE id = '${id}'`))[0]!.a
    const first = unwrap(await service.finishRemediation(db, { attemptId: missed.attemptId, retryText: 'wrong' }, at(28, 10, 2), check))
    expect(first).toEqual({ ok: false, reason: 'no' })
    for (const retryText of [right, null])
      expect(unwrap(await service.finishRemediation(db, { attemptId: missed.attemptId, retryText }, at(28, 10, 3), check))).toEqual(first)
    expect(await rows(db, 'SELECT retry_text, retry_ok, skipped, error_kind FROM remediations')).toEqual([
      { retry_text: 'wrong', retry_ok: 0, skipped: 0, error_kind: 'ending' },
    ])
    expect([await cardRow(db, id), (await logs(db, id)).length]).toEqual([after, 2])
  })

  it('REQ-007 records a skip, and has nothing to say where the answer cannot be checked', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const missed = await answer(db, view, 1, null, at(1))
    expect(unwrap(await service.finishRemediation(db, { attemptId: missed.attemptId, retryText: null }, at(1), () => null))).toEqual({ ok: null, reason: null })
    expect(await rows(db, 'SELECT skipped, retry_ok FROM remediations')).toEqual([{ skipped: 1, retry_ok: null }])
  })
})

type Op = { kind: 'grade'; grade: Grade } | { kind: 'slip' } | { kind: 'undo' } | { kind: 'later'; days: number }

/** Every card is what its reviews that are not rolled back make of it. */
async function expectReplayed(db: Db): Promise<void> {
  const { scheduler } = await schedulerFor(db.orm)
  const all = await rows<Record<string, number | string | null>>(db, 'SELECT * FROM review_logs ORDER BY rowid')
  for (const id of new Set(all.map((l) => l.card_id as string))) {
    const history = all.filter((l) => l.card_id === id)
    const live = history.filter((l) => l.rolled_back_at === null)
    const first = history[0]!
    const initial = {
      state: first.state,
      scheduleStatus: first.schedule_status,
      stability: first.stability,
      stabilityFast: first.stability_fast,
      difficulty: first.difficulty,
      dueAt: first.due_at,
      lastReviewAt: first.last_review_at,
      reps: first.reps,
      lapses: first.lapses,
      scheduledDays: first.scheduled_days,
      learningStep: first.learning_step,
    } as Parameters<typeof scheduler.replay>[1]
    const reviews = live.map((l) => ({ rating: Grade.parse(l.rating), reviewedAt: l.reviewed_at as number }))
    const card = (await getCard(db.orm, id))!
    expect(pick(toCard(card))).toEqual(scheduler.replay(id, initial, reviews))
    expect(card.misses).toBe(live.filter((l) => isMiss(l.state as number, Grade.parse(l.rating), l.slip === 1)).length)
    expect({ successDays: card.successDays, firstRating: card.firstRating }).toEqual(
      summarise(live.map((l) => ({ rating: Grade.parse(l.rating), slip: l.slip === 1, studyDay: l.study_day as string }))),
    )
  }
}

describe('grade, slip and undo in any order', () => {
  it('REQ-002 leaves every card equal to a replay of the rows that are not rolled back, and loses no row', { timeout: 60_000 }, async () => {
    const op: fc.Arbitrary<Op> = fc.oneof(
      { weight: 5, arbitrary: fc.constantFrom<Grade>(1, 1, 2, 3, 4).map((g): Op => ({ kind: 'grade', grade: g })) },
      { weight: 3, arbitrary: fc.constant<Op>({ kind: 'slip' }) },
      { weight: 2, arbitrary: fc.constant<Op>({ kind: 'undo' }) },
      { weight: 2, arbitrary: fc.integer({ min: 1, max: 20 }).map((days): Op => ({ kind: 'later', days })) },
    )
    await fc.assert(
      fc.asyncProperty(fc.array(op, { minLength: 4, maxLength: 30 }), async (ops) => {
        const { db } = await studying()
        await rows(db, `UPDATE cards SET suspended_at = 1 WHERE mode <> 'typed'`)
        let now = at(1)
        let view = await start(db, now)
        const ids = new Set<string>()
        for (const next of ops) {
          now += 60_000
          if (next.kind === 'later') {
            now += next.days * 86_400_000
            view = await start(db, now)
          } else if (next.kind === 'grade') {
            if (view.current) view = (await answer(db, view, next.grade, 'typed', now)).view
          } else if (next.kind === 'undo') {
            if (view.lastAttemptId) view = unwrap(await undo(db, view, now))
          } else if (view.lastAttemptId) {
            const result = await service.chooseCause(db, { sessionId: view.sessionId, attemptId: view.lastAttemptId, cause: 'slip', replacementId: randomUUID() }, now)
            if (result.ok) view = result.data.session
            else expect(result.error.code).toBe('invalid')
          }
          const rowsNow = await rows<{ id: string }>(db, 'SELECT id FROM review_logs')
          const have = new Set(rowsNow.map((r) => r.id))
          for (const id of ids) expect(have.has(id)).toBe(true)
          for (const id of have) ids.add(id)
        }
        expect(view.studyDay <= studyDayOf(now)).toBe(true)
        await expectReplayed(db)
        await db.close()
      }),
      { numRuns: 25 },
    )
  })
})
