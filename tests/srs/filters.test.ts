import { afterAll, describe, expect, it } from 'vitest'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import { NoteData, readJson, writeJson } from '~/db/json.server'
import type { NoteDetail } from '~/lib/shared/content'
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

  it('R7.2.4 tells what nobody has read from what is in doubt, and chapters count both', async () => {
    const { db, seen } = await studied()
    const [a, b, c] = seen.map((n) => n.lemma)
    const [x, y, z] = seen.map((n) => n.id)
    await rows(db, `UPDATE notes SET review_status = 'needs-review' WHERE id IN ('${x}', '${y}') RETURNING id`)
    await rows(db, `UPDATE notes SET author_doubt = 'Is this said?' WHERE id = '${y}' RETURNING id`)
    await rows(db, `UPDATE notes SET doubt_note = 'odd' WHERE id = '${z}' RETURNING id`)
    expect(await names(db, { reading: 'unread' })).toEqual([a])
    expect((await names(db, { reading: 'doubt' })).sort()).toEqual([b, c].sort())
    // The page of doubtful items lists exactly what is in doubt, however much has not been read.
    expect(unwrap(await library.listDoubtful(db, null, at(20))).map((h) => h.lemma).sort()).toEqual([b, c].sort())
    expect((await list(db, {})).hits.filter((h) => h.unsure).map((h) => h.lemma)).toEqual([b])
    const all = unwrap(await library.listCollections(db, null, at(20)))
    expect([all.reduce((n, one) => n + one.unread, 0), all.reduce((n, one) => n + one.inDoubt, 0)]).toEqual([1, 2])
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

describe('R7.1.5 English items in search and filters', () => {
  /** Puts fields on the first items of the test course, as the content of a pack does. */
  async function withDetails(...details: Partial<NoteDetail>[]) {
    const { db } = await studying()
    const notes = (await rows<{ id: string; lemma: string; data: string }>(db, 'SELECT id, lemma, data FROM notes ORDER BY lemma, id')).slice(0, details.length)
    for (const [i, note] of notes.entries()) {
      const data = readJson(NoteData, note.data)
      await db.client.execute({ sql: 'UPDATE notes SET data = ? WHERE id = ?', args: [writeJson(NoteData, { ...data, detail: { ...data.detail, ...details[i] } }), note.id] })
    }
    return { db, lemmas: notes.map((n) => n.lemma) }
  }

  it('R7.1.5 filters by region, how common, and what is safe at work', async () => {
    const { db, lemmas } = await withDetails({ region: 'british', rudeness: 'rude', tier: 1 }, { region: 'american', rudeness: 'none', tier: 2 }, { region: 'british', rudeness: 'offensive' }, { rudeness: 'mild' })
    const [rude, clean, offensive, mild] = lemmas
    expect((await names(db, { region: 'british' })).sort()).toEqual([rude, offensive].sort())
    expect(await names(db, { region: 'british', tier: 1 })).toEqual([rude])
    expect(await names(db, { rudeness: 'mild' })).toEqual([mild])
    expect((await names(db, { rudeness: 'rude' })).sort()).toEqual([rude, offensive].sort())
    const safe = await names(db, { rudeness: 'safe' })
    expect(safe).toContain(clean)
    for (const word of [rude, offensive, mild]) expect(safe).not.toContain(word)
    // The user's own item has not been judged, so it is not called safe.
    await rows(db, `UPDATE notes SET origin = 'user', data = json_remove(data, '$.detail.rudeness') WHERE lemma = '${clean}' RETURNING id`)
    expect(await names(db, { rudeness: 'safe' })).not.toContain(clean)
    expect((await library.listNotes(db, { track: null, collectionId: null, query: '', offset: 0, region: "x' OR 1" as never }, at(1))).ok).toBe(false)
  })

  it('R7.1.5 finds an item by its nuance, neutral word, region, rudeness and currency', async () => {
    const { db, lemmas } = await withDetails({ nuance: 'Said of a *zebracorn* car.', neutralEquivalent: 'exhaustified', region: 'australian', rudeness: 'offensive', currency: 'dated' }, { rudeness: 'none' })
    for (const query of ['zebracorn', 'zebracorn car', 'exhaustified', 'australian', 'offensive', 'dated', 'brac', 'zebräcorn']) expect(await names(db, {}, { query }), query).toEqual([lemmas[0]])
    expect(await names(db, {}, { query: 'none' })).toEqual([])
  })

  it('R7.1.5 an item that means the word stands before one that only mentions it', async () => {
    const { db, lemmas } = await withDetails({ nuance: 'zebracorn zebracorn zebracorn' }, {})
    await rows(db, `UPDATE notes SET data = json_set(data, '$.gloss', 'a zebracorn, a large and very long gloss for a small animal') WHERE lemma = '${lemmas[1]}' RETURNING id`)
    expect(await names(db, {}, { query: 'zebracorn' })).toEqual([lemmas[1], lemmas[0]])
  })

  it('R7.1.5 a pack opens without its items, which come 50 at a time', async () => {
    const { db } = await studying()
    const id = await collectionId(db, 'Alpha')
    const { notes, ...rest } = unwrap(await library.getChapter(db, { id }, at(1)))
    expect(notes.length).toBeGreaterThan(0)
    expect(unwrap(await library.getPack(db, { id }, at(1)))).toEqual(rest)
    expect((await library.getPack(db, { id: crypto.randomUUID() }, at(1))).ok).toBe(false)
  })
})
