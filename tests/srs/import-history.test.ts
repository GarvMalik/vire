import { randomUUID } from 'node:crypto'
import * as fc from 'fast-check'
import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as memory from '~/db/memory-service.server'
import { openDatabase, type Db } from '~/db/open.server'
import * as repo from '~/db/repo.server'
import { schedulerFor } from '~/db/service.server'
import * as transfer from '~/db/transfer-service.server'
import { DEFAULT_WEIGHTS, pick } from '~/lib/srs/scheduler'
import { studyDayOf } from '~/lib/shared/day'
import type { Grade, SchedulerState } from '~/lib/shared/scheduling'
import { fixture, writeContent } from './content-fixtures'
import { at, cleanUp, rows, tempDir, unwrap } from './helpers'

// Whole histories are written and fitted here, which is slow beside other test files on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

const open: Db[] = []
async function done() {
  for (const db of open.splice(0)) await db.close()
  await cleanUp()
}
afterEach(done)

async function install(): Promise<Db> {
  const db = await openDatabase({ mode: 'test', dir: tempDir(), now: at(1), contentDir: writeContent(fixture()) })
  open.push(db)
  return db
}

const DAY = 86_400_000
/** The same card in every installation, whatever its ids are. */
const CARDS = `SELECT c.id FROM cards c JOIN notes n ON n.id = c.note_id ORDER BY n.content_key, c.place LIMIT 6`

type Plan = { card: number; grades: Grade[]; undo: boolean }
const plans = fc.array(
  fc.record({ card: fc.nat(5), grades: fc.array(fc.constantFrom<Grade>(1, 2, 3, 4), { minLength: 1, maxLength: 3 }), undo: fc.boolean() }),
  { maxLength: 4 },
)

/** Reviews cards, each in turn, a day apart, and takes the last review back where asked. */
async function review(db: Db, plan: Plan[], from: number) {
  const ids = (await rows<{ id: string }>(db, CARDS)).map((r) => r.id)
  let now = from
  for (const { card: n, grades, undo } of plan) {
    const id = ids[n] as string
    await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const { scheduler, settings, weightsId } = await schedulerFor(tx)
        for (const grade of grades) {
          now += DAY
          await repo.saveReview(tx, scheduler, {
            card: (await repo.getCard(tx, id))!, grade, slip: false, sessionId: null, attemptId: randomUUID(),
            studyDay: studyDayOf(now), durationMs: 1000, answerText: null, weightsId,
            settings: { desiredRetention: settings.desiredRetention, maximumIntervalDays: settings.maximumIntervalDays }, now,
          })
        }
        if (!undo) return
        const log = (await repo.cardHistory(tx, id)).at(-1)!
        await repo.undoReview(tx, scheduler, (await repo.getCard(tx, id))!, log, weightsId, now)
      }),
    )
  }
}

/** Weights of its own, in use, as if fitted here. */
async function ownWeights(db: Db): Promise<string> {
  const id = randomUUID()
  const weights = JSON.stringify(DEFAULT_WEIGHTS.map((w, i) => (i < 4 ? w * 1.3 : w)))
  await db.orm.run(sql`INSERT INTO weight_sets VALUES (${id}, 'FSRS-7', ${weights}, NULL, NULL, 0, 5)`)
  unwrap(await memory.useWeights(db, { id, moveDueDates: false }, at(2)))
  return id
}

async function exportOf(db: Db): Promise<string> {
  let out = ''
  for await (const part of transfer.exportAs(db, 'json')) out += part
  return out
}

async function importInto(db: Db, text: string) {
  const input = { name: 'v.json', text, columns: null, track: 'fi' as const }
  const preview = unwrap(await transfer.previewImport(db, input, at(100)))
  unwrap(await transfer.runImport(db, { ...input, deck: null, token: preview.token }, at(100)))
  return preview
}

type Log = { id: string; attempt_id: string; card_id: string; weights_id: string | null; rolled_back_at: number | null }
const logs = (db: Db) => rows<Log & Record<string, unknown>>(db, 'SELECT * FROM review_logs ORDER BY rowid')

async function assertReplayed(db: Db) {
  const { scheduler } = await schedulerFor(db.orm)
  for (const { id } of await rows<{ id: string }>(db, 'SELECT id FROM cards')) {
    const card = repo.toCard((await repo.getCard(db.orm, id))!)
    const history = await repo.cardHistory(db.orm, id)
    const first = history[0]
    if (!first) {
      expect(card.state).toBe(0)
      continue
    }
    const want = scheduler.replay(id, pick(first as SchedulerState), history.map((l) => ({ rating: l.rating as Grade, reviewedAt: l.reviewedAt })))
    for (const key of ['state', 'reps', 'lapses', 'learningStep', 'lastReviewAt'] as const) expect(card[key], key).toBe(want[key])
    for (const key of ['stability', 'stabilityFast', 'difficulty'] as const) expect(card[key], key).toBeCloseTo(want[key], 8)
  }
}

describe('history into a database in use', () => {
  it('REQ-014 loses no log from either side but those counted as skipped, and keeps cards consistent', async () => {
    await fc.assert(
      fc.asyncProperty(plans, plans, fc.boolean(), fc.boolean(), async (onOld, onNew, sameLineage, fitted) => {
        const old = await install()
        const fresh = await install()
        // The same ids, as after a restore on another machine, or only the same content keys.
        if (sameLineage) await importInto(fresh, await exportOf(old))
        const weights = fitted ? await ownWeights(old) : null
        await review(old, onOld, at(3))
        await review(fresh, onNew, at(40))
        const [theirs, mine] = [await logs(old), await logs(fresh)]
        const reviewedHere = new Set(mine.map((l) => l.card_id))
        const texts = await rows(fresh, 'SELECT id, prompt, answer FROM cards ORDER BY id')

        const file = await exportOf(old)
        const preview = await importInto(fresh, file)
        const after = await logs(fresh)
        const byId = new Map(after.map((l) => [l.id, l]))
        for (const log of mine) expect(byId.get(log.id)).toEqual(log)
        const arrived = theirs.filter((l) => byId.has(l.id))
        expect(preview.add.reviews).toBe(arrived.length)
        const message = preview.problems.find((p) => p.message.includes('not imported'))?.message
        expect(theirs.length - arrived.length).toBe(Number(message?.split(' ')[0] ?? 0))
        expect(preview.skip).toBeGreaterThanOrEqual(theirs.length - arrived.length)
        for (const log of arrived) {
          const here = byId.get(log.id)!
          expect([here.attempt_id, here.weights_id, here.rolled_back_at]).toEqual([log.attempt_id, log.weights_id, log.rolled_back_at])
          // Never mixed into a card that had a history of its own.
          expect(reviewedHere.has(here.card_id)).toBe(false)
        }
        // A new installation with no work of its own takes the file's text and weights as they are.
        if (mine.length > 0) {
          expect(await rows(fresh, 'SELECT id, prompt, answer FROM cards ORDER BY id')).toEqual(texts)
          if (weights) expect((await rows(fresh, `SELECT active FROM weight_sets WHERE id = '${weights}'`))[0]).toEqual({ active: 0 })
        }
        await assertReplayed(fresh)

        const again = await importInto(fresh, file)
        expect(again.add).toMatchObject({ cards: 0, reviews: 0, notes: 0 })
        expect(await logs(fresh)).toEqual(after)
        await done()
      }),
      { numRuns: 20 },
    )
  }, 120_000)

  it('REQ-014 gives a card never reviewed here its history, under other weights, without touching its text', async () => {
    const old = await install()
    const weights = await ownWeights(old)
    await review(old, [{ card: 0, grades: [3, 3, 1], undo: false }], at(3))
    await old.orm.run(sql`UPDATE cards SET misses = 1, leech_at = 9, suspended_at = 8, reformulated_at = 7 WHERE reps > 0`)
    const fresh = await install()
    await review(fresh, [{ card: 1, grades: [3], undo: false }], at(40))
    const preview = await importInto(fresh, await exportOf(old))
    expect(preview.add).toMatchObject({ cards: 0, reviews: 3 })
    const card = await rows(fresh, 'SELECT misses, leech_at, suspended_at, reformulated_at, reps FROM cards WHERE leech_at IS NOT NULL')
    expect(card).toEqual([{ misses: 1, leech_at: 9, suspended_at: 8, reformulated_at: 7, reps: 3 }])
    expect((await logs(fresh)).filter((l) => l.weights_id === weights)).toHaveLength(3)
    await assertReplayed(fresh)
  })

  it('REQ-014 a card suspended here before it was studied stays suspended when its history arrives', async () => {
    const old = await install()
    await review(old, [{ card: 0, grades: [3, 3], undo: false }], at(3))
    const fresh = await install()
    await review(fresh, [{ card: 1, grades: [3], undo: false }], at(40))
    const [first] = await rows<{ id: string }>(fresh, CARDS)
    await fresh.orm.run(sql`UPDATE cards SET suspended_at = 5 WHERE id = ${first?.id}`)
    expect((await importInto(fresh, await exportOf(old))).add.reviews).toBe(2)
    expect(await rows(fresh, `SELECT suspended_at, reps FROM cards WHERE id = '${first?.id}'`)).toEqual([{ suspended_at: 5, reps: 2 }])
  })
})
