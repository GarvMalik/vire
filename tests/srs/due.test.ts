import { afterAll, describe, expect, it } from 'vitest'
import { lightCards, liveQueue } from '~/db/repo.server'
import * as service from '~/db/study-service.server'
import type { Db } from '~/db/open.server'
import { availableAt, isDue, studyDayStart } from '~/lib/srs/due'
import { studyDayOf } from '~/lib/shared/day'
import { at, cardRow, cleanUp, gradeInput, rows, seeded, start, unwrap } from './helpers'

afterAll(cleanUp)

const offered = async (db: Db, id: string, now: number) => (await liveQueue(db.orm, [id], now, studyDayOf(now))).length === 1
const loaded = async (db: Db, id: string, now: number) => (await lightCards(db.orm, { now, day: studyDayOf(now) })).some((c) => c.id === id)
const queueOf = async (db: Db, sessionId: string) =>
  JSON.parse((await rows<{ queue: string }>(db, `SELECT queue FROM sessions WHERE id = '${sessionId}'`))[0]!.queue) as string[]

/** Good at 19:50 and again at 20:00: the second puts the card in review with a 1-day interval. */
async function oneDayCard() {
  const db = await seeded(at(1, 19))
  const view = await start(db, at(1, 19, 50))
  const card = view.current!
  unwrap(await service.gradeCard(db, gradeInput(view, card, 3), at(1, 19, 50)))
  unwrap(await service.gradeCard(db, gradeInput(view, { ...card, version: 1 }, 3), at(1, 20)))
  expect(await cardRow(db, card.id)).toMatchObject({ state: 2, due_at: at(2, 20) })
  return { db, id: card.id }
}

/** Runs with the process in another time zone, which Node follows at once. */
function inZone(zone: string, work: () => void): void {
  const before = process.env.TZ
  process.env.TZ = zone
  try {
    work()
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
}

describe('due', () => {
  it('REQ-001 a review card graded at 20:00 with a 1-day interval is offered at 08:00 the next day, not at 03:59', async () => {
    const { db, id } = await oneDayCard()
    expect([await offered(db, id, at(2, 3, 59)), await loaded(db, id, at(2, 3, 59))]).toEqual([false, false])
    expect([await offered(db, id, at(2, 8)), await loaded(db, id, at(2, 8))]).toEqual([true, true])
    const session = await start(db, at(2, 8))
    expect(await queueOf(db, session.sessionId)).toContain(id)
  })

  it('REQ-001 today reports the start of the study day as the time a review card becomes available', async () => {
    const { db, id } = await oneDayCard()
    // Leave only this card, so that it decides the next time.
    await rows(db, `UPDATE cards SET suspended_at = 1 WHERE id <> '${id}'`)
    expect(unwrap(await service.getToday(db, null, at(1, 21))).nextDueAt).toBe(at(2, 4))
    expect(unwrap(await service.getToday(db, null, at(2, 4))).due).toEqual({ fi: 1, en: 0 })
  })

  it('REQ-001 a learning step is due at its exact time', async () => {
    const db = await seeded()
    const view = await start(db, at(1))
    const id = view.current!.id
    unwrap(await service.gradeCard(db, gradeInput(view, view.current!, 3), at(1)))
    const due = at(1, 10, 10)
    expect([await offered(db, id, due - 1), await loaded(db, id, due - 1), await offered(db, id, due)]).toEqual([false, false, true])
  })

  it('REQ-004 a card graded today is not offered again today because its due time falls in the day', async () => {
    const { db, id } = await oneDayCard()
    // As on a 25-hour day: in review, graded today, and due again before 04:00 tomorrow.
    await rows(db, `UPDATE cards SET due_at = ${at(2, 3)} WHERE id = '${id}'`)
    await rows(db, 'UPDATE sessions SET ended_at = 1')
    const session = await start(db, at(1, 21))
    expect(await queueOf(db, session.sessionId)).not.toContain(id)
    expect([session.current?.id === id, session.upcoming?.id === id]).toEqual([false, false])
  })

  it('REQ-001 a session kept past 04:00 goes by its own study day', () => {
    const card = { state: 2, dueAt: at(2, 9) }
    expect(isDue(card, at(2, 10), '2026-12-01')).toBe(false)
    expect(isDue(card, at(2, 10), '2026-12-02')).toBe(true)
    expect(isDue({ state: 1, dueAt: at(2, 9) }, at(2, 10), '2026-12-01')).toBe(true)
    expect(isDue({ state: 0, dueAt: 0 }, at(2), '2026-12-02')).toBe(false)
  })

  it('REQ-001 works on clock-change days and after a change of time zone', () => {
    inZone('Europe/Helsinki', () => {
      // The study day of 28 March 2026 is 23 hours long, that of 24 October is 25.
      for (const [day, hours] of [['2026-03-28', 23], ['2026-10-24', 25]] as const) {
        const start = studyDayStart(studyDayOf(studyDayStart(day) + 30 * 3_600_000))
        expect((start - studyDayStart(day)) / 3_600_000).toBe(hours)
        expect(new Date(start).getHours()).toBe(4)
        const card = { state: 2, dueAt: start + 16 * 3_600_000 }
        expect(availableAt(card)).toBe(start)
        expect(isDue(card, start - 1, day)).toBe(false)
        expect(isDue(card, start, studyDayOf(start))).toBe(true)
      }
    })
    // 18:00 UTC on 2 December. In Tokyo that is 03:00 on the 3rd, still the study day of the 2nd.
    const dueAt = Date.UTC(2026, 11, 2, 18)
    const starts = [
      ['Europe/Helsinki', Date.UTC(2026, 11, 2, 2)],
      ['America/New_York', Date.UTC(2026, 11, 2, 9)],
      ['Asia/Tokyo', Date.UTC(2026, 11, 1, 19)],
    ] as const
    for (const [zone, start] of starts) inZone(zone, () => expect(availableAt({ state: 2, dueAt })).toBe(start))
  })
})
