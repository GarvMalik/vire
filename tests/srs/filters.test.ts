import { afterAll, describe, expect, it } from 'vitest'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import { NO_FILTERS, PROGRESS, type Filters } from '~/lib/shared/library'
import { at, cleanUp, rows, start, unwrap } from './helpers'
import { collectionId, finish, studying } from './phase4-helpers'

afterAll(cleanUp)

const list = async (db: Db, filters: Partial<Filters>, more: { query?: string; collectionId?: string | null } = {}) =>
  unwrap(await library.listNotes(db, { track: null, collectionId: null, query: '', offset: 0, ...NO_FILTERS, ...filters, ...more }, at(20)))
const names = async (...args: Parameters<typeof list>) => (await list(...args)).hits.map((h) => h.lemma)

/** One day of study graded Good, then cards made settled or put aside by hand. */
async function studied() {
  const { db } = await studying()
  await finish(db, await start(db, at(2)), 2)
  const seen = await rows<{ id: string; lemma: string }>(db, 'SELECT DISTINCT n.id, n.lemma FROM notes n JOIN cards c ON c.note_id = n.id WHERE c.state <> 0 ORDER BY n.id')
  expect(seen.length).toBeGreaterThan(2)
  return { db, seen }
}
const settle = (db: Db, noteId: string) =>
  rows(db, `UPDATE cards SET state = 2, stability = 90, stability_fast = 90, success_days = 3, first_rating = 3, last_review_at = ${at(3)} WHERE note_id = '${noteId}' RETURNING id`)

describe('REQ-027 filters in the long lists', () => {
  it('REQ-027 puts every item in exactly one state of progress', async () => {
    const { db, seen } = await studied()
    await settle(db, seen[0]!.id)
    const everything = (await names(db, {})).sort()
    const parts = await Promise.all(PROGRESS.map((progress) => names(db, { progress })))
    expect(parts.flat().sort()).toEqual(everything)
    const [fresh, learning, settled] = parts
    expect(settled).toEqual([seen[0]!.lemma])
    expect(learning!.sort()).toEqual(seen.slice(1).map((n) => n.lemma).sort())
    expect(fresh!.length).toBe(everything.length - seen.length)
  })

  it('REQ-027 an item is not settled while one of its cards is still new, and one put aside was still seen', async () => {
    const { db, seen } = await studied()
    const id = seen[0]!.id
    await settle(db, id)
    await rows(db, `UPDATE cards SET state = 0, last_review_at = NULL WHERE id = (SELECT id FROM cards WHERE note_id = '${id}' ORDER BY place LIMIT 1) RETURNING id`)
    const cards = await rows(db, `SELECT id FROM cards WHERE note_id = '${id}'`)
    if (cards.length > 1) expect(await names(db, { progress: 'settled' })).toEqual([])
    await settle(db, id)
    await rows(db, `UPDATE cards SET suspended_at = 1 WHERE note_id = '${id}' RETURNING id`)
    expect(await names(db, { progress: 'settled' })).toEqual([])
    expect(await names(db, { progress: 'learning' })).toContain(seen[0]!.lemma)
  })

  it('REQ-027 lists by level, and leaves out what has none', async () => {
    const { db, seen } = await studied()
    await rows(db, 'UPDATE notes SET cefr = NULL RETURNING id')
    await rows(db, `UPDATE notes SET cefr = 'A2.1' WHERE id = '${seen[0]!.id}' RETURNING id`)
    await rows(db, `UPDATE notes SET cefr = 'A1.3' WHERE id = '${seen[1]!.id}' RETURNING id`)
    expect(await names(db, { level: 'A2' })).toEqual([seen[0]!.lemma])
    expect((await list(db, { level: 'C1' })).total).toBe(0)
    expect(await names(db, { level: 'A1', progress: 'new' })).toEqual([])
  })

  it('REQ-027 brings what was seen last to the top, also in a search and in a chapter', async () => {
    const { db, seen } = await studied()
    const last = seen.at(-1)!
    await settle(db, last.id)
    const { hits, total } = await list(db, { order: 'seen' })
    expect([hits[0]!.lemma, hits[0]!.seenAt]).toEqual([last.lemma, at(3)])
    expect(total).toBe((await list(db, {})).total)
    const times = hits.map((h) => h.seenAt ?? 0)
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(times.at(-1)).toBe(0)
    expect((await names(db, { order: 'seen' }, { query: 'gloss' }))[0]).toBe(last.lemma)
    expect((await list(db, { progress: 'settled' }, { query: 'gloss' })).total).toBe(1)
    const alpha = await collectionId(db, 'Alpha')
    const inAlpha = await names(db, {}, { collectionId: alpha })
    expect((await names(db, { progress: 'new' }, { collectionId: alpha })).every((n) => inAlpha.includes(n))).toBe(true)
  })

  it('REQ-027 a chapter says when it was last seen', async () => {
    const { db } = await studying()
    const seenOnes = async () => unwrap(await library.listCollections(db, null, at(2))).filter((c) => c.seenAt !== null)
    expect(await seenOnes()).toEqual([])
    await finish(db, await start(db, at(2)), 2)
    const [chapter] = await seenOnes()
    expect(chapter!.seenAt).toBeGreaterThanOrEqual(at(2))
  })

  it('REQ-027 refuses a level or an order that is not one', async () => {
    const { db } = await studying()
    for (const wrong of [{ level: '%' }, { progress: 'old' }, { order: 'n.id; DROP TABLE notes' }])
      expect((await library.listNotes(db, { track: null, collectionId: null, query: '', offset: 0, ...(wrong as object) }, at(1))).ok).toBe(false)
  })
})
