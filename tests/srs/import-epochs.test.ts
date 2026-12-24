/** REQ-014 and REQ-6304: a file made after a memory reset keeps its study epochs apart when it is imported. */
import { afterEach, describe, expect, it } from 'vitest'
import * as memory from '~/db/memory-service.server'
import type { Db } from '~/db/open.server'
import { memoryOnlyReset } from '~/db/reset-service.server'
import * as transfer from '~/db/transfer-service.server'
import { at, cleanUp, grade, openTest, rows, seeded, start, unwrap } from './helpers'

afterEach(cleanUp)

type File = { tables: Record<string, Record<string, unknown>[]> }
type Epoch = { id: number; ended_at: number | null; reason: string }

async function read(db: Db): Promise<string> {
  let out = ''
  for await (const part of transfer.exportAs(db, 'json')) out += part
  return out
}

async function importFile(db: Db, text: string, now = at(20)) {
  const input = { name: 'vire.json', text, columns: null, track: 'fi' as const }
  const { token } = unwrap(await transfer.previewImport(db, input, now))
  return unwrap(await transfer.runImport(db, { ...input, deck: null, token }, now))
}

/** Grades the first cards of the day, each once. */
async function study(db: Db, day: number, count: number): Promise<void> {
  let view = await start(db, at(day))
  for (let i = 0; i < count; i++) view = await grade(db, view, 3, at(day, 10, i))
}

/** Three reviews, a memory reset, then `after` more. */
async function resetOnce(after: number): Promise<Db> {
  const db = await seeded()
  await study(db, 1, 3)
  await memoryOnlyReset(db, { keepSuspended: true }, at(2))
  if (after > 0) await study(db, 3, after)
  return db
}

const epochs = (db: Db) => rows<Epoch>(db, 'SELECT * FROM study_epochs ORDER BY id')
const openEpochs = async (db: Db) => (await epochs(db)).filter((e) => e.ended_at === null)
const reviews = async (db: Db, scope: 'current' | 'all') => unwrap(await memory.getMemoryStats(db, { scope }, at(20))).reviews
const logs = (db: Db) => rows(db, 'SELECT * FROM review_logs ORDER BY rowid')
/** By what a card is, because ids differ between installations. */
const schedule = (db: Db) =>
  rows<{ k: string; epoch: number }>(
    db,
    `SELECT n.content_key || ' ' || c.mode || ' ' || c.place AS k, c.state, c.reps, c.due_at, c.last_review_at, c.stability, c.success_days
     FROM cards c JOIN notes n ON n.id = c.note_id ORDER BY k`,
  )
const without = (file: string, change: (tables: File['tables']) => void): string => {
  const value = JSON.parse(file) as File
  change(value.tables)
  return JSON.stringify(value)
}

describe('study epochs in a file', () => {
  it('REQ-014 REQ-6304 an empty database gets the same epochs, reviews and schedule', async () => {
    const source = await resetOnce(2)
    const file = await read(source)
    const target = await openTest()
    expect((await importFile(target, file)).problems).toEqual([])
    expect(await epochs(target)).toEqual(await epochs(source))
    expect(await logs(target)).toEqual(await logs(source))
    expect(await schedule(target)).toEqual(await schedule(source))
    expect([await reviews(target, 'current'), await reviews(target, 'all')]).toEqual([2, 5])
    expect(await read(target)).toBe(file)
  })

  it('REQ-014 REQ-6304 a reset with no review after it is still a reset', async () => {
    const target = await openTest()
    await importFile(target, await read(await resetOnce(0)))
    expect([await reviews(target, 'current'), await reviews(target, 'all')]).toEqual([0, 3])
    expect(await openEpochs(target)).toMatchObject([{ id: 2 }])
  })

  it('REQ-014 REQ-6304 in a database with reviews, its epoch stays the current one and takes only what is current in the file', async () => {
    const source = await resetOnce(5)
    const target = await seeded()
    await study(target, 4, 1)
    const own = await logs(target)
    const [before] = await openEpochs(target)

    await importFile(target, await read(source))
    expect(await openEpochs(target)).toEqual([before])
    expect((await logs(target)).slice(0, own.length)).toEqual(own)
    // The one card with a review of its own here keeps it, and the file's reviews of that card are left out.
    const [reviewed] = await rows<{ k: string }>(
      target,
      `SELECT n.content_key || ' ' || c.mode || ' ' || c.place AS k FROM review_logs l JOIN cards c ON c.id = l.card_id JOIN notes n ON n.id = c.note_id ORDER BY l.rowid LIMIT 1`,
    )
    const split = await rows<{ current: number; n: number }>(
      source,
      `SELECT l.epoch_id = 2 AS current, count(*) AS n FROM review_logs l JOIN cards c ON c.id = l.card_id JOIN notes n ON n.id = c.note_id
       WHERE n.content_key || ' ' || c.mode || ' ' || c.place <> '${reviewed!.k}' GROUP BY 1 ORDER BY 1`,
    )
    const [past, current] = split.map((s) => s.n) as [number, number]
    expect([past, current].every((n) => n > 0)).toBe(true)
    expect(await reviews(target, 'current')).toBe(1 + current)
    expect(await reviews(target, 'all')).toBe(1 + current + past)
    // Every other card that the file has a review of has the file's schedule.
    const inFile = new Set(
      (await rows<{ k: string }>(source, `SELECT n.content_key || ' ' || c.mode || ' ' || c.place AS k FROM cards c JOIN notes n ON n.id = c.note_id WHERE c.id IN (SELECT card_id FROM review_logs)`)).map((c) => c.k),
    )
    const others = (list: { k: string }[]) => list.filter((c) => inFile.has(c.k) && c.k !== reviewed!.k)
    expect(others(await schedule(source)).length).toBeGreaterThan(2)
    expect(others(await schedule(target))).toEqual(others(await schedule(source)))

    // Another time adds nothing, and the next reset closes the one open epoch.
    const count = (await epochs(target)).length
    expect((await importFile(target, await read(source))).add.reviews).toBe(0)
    expect(await epochs(target)).toHaveLength(count)
    await memoryOnlyReset(target, { keepSuspended: true }, at(21))
    expect(await openEpochs(target)).toHaveLength(1)
    expect(await reviews(target, 'current')).toBe(0)
  })

  it.each([
    ['studied since the reset', 2, 2],
    ['not studied since the reset', 0, 0],
  ])('REQ-014 REQ-6304 a file from before epochs were exported, %s', async (_name, after, current) => {
    const file = without(await read(await resetOnce(after)), (tables) => delete tables.study_epochs)
    const target = await openTest()
    expect((await importFile(target, file)).problems).toEqual([])
    expect([await reviews(target, 'current'), await reviews(target, 'all')]).toEqual([current, 3 + after])
    expect(await openEpochs(target)).toMatchObject([{ id: 2 }])
  })

  it('REQ-014 a file from before there were epochs has one', async () => {
    const source = await seeded()
    await study(source, 1, 3)
    const file = without(await read(source), (tables) => {
      delete tables.study_epochs
      for (const log of tables.review_logs!) delete log.epoch_id
    })
    const target = await openTest()
    expect((await importFile(target, file)).problems).toEqual([])
    expect(await openEpochs(target)).toMatchObject([{ id: 1, reason: 'initial' }])
    expect(await reviews(target, 'current')).toBe(3)
  })

  it('REQ-014 a hostile epoch number makes no rows of its own', async () => {
    const source = await seeded()
    await study(source, 1, 2)
    const file = without(await read(source), (tables) => {
      delete tables.study_epochs
      tables.review_logs![1]!.epoch_id = 60_000
    })
    const target = await openTest()
    await importFile(target, file)
    expect((await epochs(target)).length).toBeLessThanOrEqual(3)
    expect(await openEpochs(target)).toHaveLength(1)
  })

  it('REQ-014 a file with several open epochs, or a review of an unknown one, leaves one open', async () => {
    const file = without(await read(await resetOnce(2)), (tables) => {
      for (const epoch of tables.study_epochs ?? []) epoch.ended_at = null
      tables.review_logs![0]!.epoch_id = 9
    })
    const target = await openTest()
    const done = await importFile(target, file)
    expect(done.problems).toHaveLength(1)
    expect(await openEpochs(target)).toMatchObject([{ id: 2 }])
    expect([await reviews(target, 'current'), await reviews(target, 'all')]).toEqual([2, 4])
  })
})
