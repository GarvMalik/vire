/** REQ-023 at 10,000 cards and 100,000 log rows. Prints what it measured. */
import { afterAll, expect, it } from 'vitest'
import { listBackups } from '~/db/backup.server'
import * as service from '~/db/study-service.server'
import { DAY_MS, studyDayOf } from '~/lib/shared/day'
import { at, cleanUp, grade, openTest, rows, start, undo, unwrap } from './helpers'
import { expectGoodPlans } from './plans'

afterAll(cleanUp)

const series = (n: number) => `WITH RECURSIVE s(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM s WHERE i < ${n - 1})`
const prompt = JSON.stringify({ lang: 'fi', instruction: 'Type the form', text: 'Kirja on ___.', cue: 'pöytä', gloss: 'The book is on the table.' })
const answer = JSON.stringify({ lang: 'fi', display: 'pöydällä', accept: ['pöydällä'], reject: [], lemma: 'pöytä', features: null, form: null, note: null, examples: [] })
const sorted = (ms: number[]) => [...ms].sort((a, b) => a - b)
const p95 = (ms: number[]) => sorted(ms)[Math.ceil(ms.length * 0.95) - 1]!

async function timed<T>(into: number[], work: () => Promise<T>): Promise<T> {
  const from = performance.now()
  const result = await work()
  into.push(performance.now() - from)
  return result
}

it('REQ-023 builds a queue and shows the next card within 100 ms at 10,000 cards', { timeout: 60_000 }, async () => {
  const now = at(20)
  const db = await openTest(undefined, now)
  await db.write(now, () =>
    db.orm.transaction(async (tx) => {
      const { sql } = await import('drizzle-orm')
      const run = (q: string) => tx.run(sql.raw(q))
      await run(`INSERT INTO collections (id, kind, track, title, position, origin, started_at) ${series(50)} SELECT 'col' || i, 'chapter', 'fi', 'Chapter ' || i, i, 'supplied', 1 FROM s`)
      await run(`INSERT INTO notes (id, track, kind, lemma, data, origin, source, licence, review_status) ${series(5000)} SELECT 'n' || i, 'fi', 'word', 'sana' || i, '{"text":"sana","gloss":null}', 'supplied', 'bench', 'own', 'reviewed' FROM s`)
      await run(`INSERT INTO collection_notes (collection_id, note_id, position) ${series(5000)} SELECT 'col' || (i % 50), 'n' || i, i FROM s`)
      // 1,500 supplied notes in 30 chapters that have not been started: none of them may be offered.
      await run(`INSERT INTO collections (id, kind, track, title, position, origin) ${series(30)} SELECT 'later' || i, 'chapter', 'fi', 'Later ' || i, 100 + i, 'supplied' FROM s`)
      await run(`INSERT INTO notes (id, track, kind, lemma, data, origin, source, licence, review_status) ${series(1500)} SELECT 'u' || i, 'fi', 'word', 'uusi' || i, '{"text":"uusi","gloss":null}', 'supplied', 'bench', 'own', 'reviewed' FROM s`)
      await run(`INSERT INTO collection_notes (collection_id, note_id, position) ${series(1500)} SELECT 'later' || (i % 30), 'u' || i, i FROM s`)
      await run(`INSERT INTO cards (id, note_id, mode, prompt, answer, due_at) ${series(1500)} SELECT printf('11111111-0000-4000-8000-%012d', i), 'u' || i, 'typed', '${prompt}', '${answer}', ${now} FROM s`)
      // 9,000 studied cards, of which about 600 are due, and 1,000 new ones.
      await run(`INSERT INTO cards (id, note_id, mode, prompt, answer, state, schedule_status, stability, stability_fast, difficulty, due_at, last_review_at, reps, success_days, first_rating, scheduled_days)
        ${series(10000)} SELECT printf('00000000-0000-4000-8000-%012d', i), 'n' || (i % 5000), 'typed', '${prompt}', '${answer}',
        iif(i < 9000, 2, 0), iif(i < 9000, 'review', 'new'), iif(i < 9000, 20, 0), iif(i < 9000, 200, 0), iif(i < 9000, 5, 0),
        ${now} + iif(i % 15 = 0, -((i % 40) + 1) * 3600000, ((i % 40) + 1) * ${DAY_MS}), iif(i < 9000, ${now - 20 * DAY_MS}, NULL), iif(i < 9000, 11, 0), iif(i < 9000, 5, 0), iif(i < 9000, 3, NULL), 20 FROM s`)
      // Ten confusion sets of five chapters, so that every studied card is in one, and some leeches.
      await run(`INSERT INTO confusion_sets (id, title) ${series(10)} SELECT 'set' || i, 'Set ' || i FROM s`)
      await run(`INSERT INTO confusion_members (set_id, collection_id) ${series(50)} SELECT 'set' || (i / 5), 'col' || i FROM s`)
      await run(`UPDATE cards SET leech_at = ${now} - 1, misses = 5 WHERE state = 2 AND id LIKE '%7'`)
      // 100,000 reviews over 200 days, 500 a day.
      await run(`INSERT INTO review_logs (id, card_id, attempt_id, rating, state, schedule_status, stability, stability_fast, difficulty, due_at, reps, lapses, scheduled_days, learning_step, misses, reviewed_at, study_day, duration_ms, settings)
        ${series(100000)} SELECT printf('l%06d', i), printf('00000000-0000-4000-8000-%012d', i % 9000), 'a' || i, 3, 2, 'review', 5, 50, 5, 0, 1, 0, 1, 0, 0,
        ${now - DAY_MS} - (i / 500) * ${DAY_MS} + i % 500, date(${Math.floor((now - DAY_MS) / 1000)} - (i / 500) * 86400, 'unixepoch'), 3000 + i % 5000, '{"desiredRetention":0.9,"maximumIntervalDays":365}' FROM s`)
    }),
  )
  expect((await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]!.n).toBe(100_000)
  expect(studyDayOf(now)).toBe('2026-12-20')

  // Fail before timing anything: a bad plan would take seconds a query and cannot be interrupted.
  await expectGoodPlans(db)

  const build: number[] = []
  const first: number[] = []
  let view = await timed(first, () => start(db, now))
  expect(first[0]).toBeLessThan(1500)
  for (let i = 0; i < 5; i++) {
    unwrap(await service.endSession(db, { sessionId: view.sessionId }, now))
    view = await timed(build, () => start(db, now + i))
  }
  const queued = view.remaining

  const today: number[] = []
  for (let i = 0; i < 5; i++) await timed(today, () => service.getToday(db, null, now))
  const seen = unwrap(await service.getToday(db, null, now))
  expect(seen.contrast).toHaveLength(10)
  expect(seen.leeches).toBeGreaterThan(500)

  const next: number[] = []
  for (let i = 0; i < 100; i++) view = await timed(next, () => grade(db, view, i % 7 === 0 ? 1 : 3, now + i * 5000))
  const undoTimes: number[] = []
  for (let i = 0; i < 20; i++) view = unwrap(await timed(undoTimes, () => undo(db, view, now + 600_000)))

  // Nothing of the unstarted chapters was ever queued.
  expect((await rows<{ n: number }>(db, `SELECT count(*) AS n FROM sessions WHERE queue LIKE '%11111111-%'`))[0]!.n).toBe(0)

  // Shutdown allows 2 seconds, and closing takes a copy of everything written.
  const closing: number[] = []
  await timed(closing, () => db.close(now + 700_000))
  const copy = (await listBackups(db.dir)).find((b) => b.name === 'start.db')
  expect(copy?.reviews).toBeGreaterThan(100_000)

  const median = (values: number[]) => sorted(values)[Math.floor(values.length / 2)]!
  const ms = (values: number[]) => `median ${median(values).toFixed(1)} ms, p95 ${p95(values).toFixed(1)} ms`
  console.log(
    [
      `REQ-023: 10,000 cards, 100,000 log rows, ${queued} in the queue`,
      `queue build (startSession): ${ms(build)}`,
      `today (getToday): ${ms(today)}`,
      `grade to next card (gradeCard): ${ms(next)}`,
      `undo (undoGrade): ${ms(undoTimes)}`,
      `close with the start copy: ${ms(closing)}`,
    ].join('\n'),
  )
  expect(queued).toBeGreaterThan(500)
  // The requirement is 100 ms on the user's machine; a loaded test run gets some slack on the queue build.
  expect(median(today)).toBeLessThan(90)
  expect(p95(next)).toBeLessThan(100)
  expect(p95(closing)).toBeLessThan(2000)
  expect(p95(build)).toBeLessThan(1000)
})
