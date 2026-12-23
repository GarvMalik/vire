import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import * as capture from '~/db/capture-service.server'
import { syncContent } from '~/db/content.server'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import * as service from '~/db/study-service.server'
import type { DraftNote } from '~/lib/shared/capture'
import { card, fixture, note, writeContent } from './content-fixtures'
import { at, cleanUp, openTest, rows, start, unwrap } from './helpers'

afterAll(cleanUp)

async function loaded(): Promise<Db> {
  const db = await openTest()
  const content = fixture()
  content.chapters[0]!.notes.push(note('fi.verbs.alpha.x', 'kirjasto'))
  await syncContent(db, at(1), writeContent(content))
  return db
}

const source = note('fi.pack.x.y', 'halko')
const draft: DraftNote = {
  track: 'fi',
  kind: 'word',
  lemma: 'halko',
  pos: 'noun',
  cefr: null,
  gloss: 'log of firewood',
  detail: source.detail,
  cards: source.cards,
}
const fields = { text: 'halko', kind: 'fi-word' as const, track: 'fi' as const, lemmas: ['halko'] }
const count = async (db: Db, table: string, where = '1') => (await rows<{ n: number }>(db, `SELECT count(*) AS n FROM ${table} WHERE ${where}`))[0]!.n

describe('duplicates', () => {
  it('REQ-009 are found by exact text, by lemma and by likeness, closest first, within the language', async () => {
    const db = await loaded()
    const found = async (text: string, lemmas: string[], track: 'fi' | 'en' = 'fi') =>
      (await capture.findDuplicates(db, { text, lemmas, track })).map((d) => [d.lemma, d.match])
    expect(await found('Kirja.', [])).toEqual([['kirja', 'exact'], ['kirjasto', 'similar']])
    expect(await found('kirjoissa', ['kirja'])).toEqual([['kirja', 'lemma']])
    expect(await found('kirjastot', [])).toEqual([['kirjasto', 'similar'], ['kirja', 'similar']])
    expect(await found('kirja', [], 'en')).toEqual([])
    expect(await found('zebra', [])).toEqual([])
  })
})

describe('captures', () => {
  it('REQ-009 keeps the typed text and its draft, newest first, until accepted or discarded', async () => {
    const db = await loaded()
    const first = unwrap(await capture.createCapture(db, { ...fields, text: 'kirja', lemmas: [] }, at(1)))
    expect(first).toMatchObject({ status: 'recognised', link: null, message: null, suggestions: [], duplicates: [{ lemma: 'kirja', match: 'exact' }, {}] })
    const second = unwrap(await capture.createCapture(db, { ...fields, kind: 'link', link: { url: 'https://example.org/a', title: null }, status: 'manual', message: 'No key.' }, at(2)))
    const ready = unwrap(
      await capture.updateCapture(
        db,
        { id: second.id, status: 'ready', message: null, link: { url: 'https://example.org/a', title: 'A' }, suggestions: [{ note: draft, warnings: [], selected: [true, false] }] },
        at(2),
      ),
    )
    expect(ready).toMatchObject({ status: 'ready', text: 'halko', link: { title: 'A' }, suggestions: [{ selected: [true, false] }] })
    expect(unwrap(await capture.getCapture(db, { id: second.id }, at(2)))).toEqual(ready)
    expect(unwrap(await capture.openCaptures(db, null, at(2))).map((c) => c.id)).toEqual([second.id, first.id])
    // One that cannot be read does not hide the others.
    await db.orm.run(sql`INSERT INTO captures VALUES ('odd', 'x', NULL, NULL, 'ready', NULL, 9)`)
    expect(unwrap(await capture.openCaptures(db, null, at(2))).map((c) => c.id)).toEqual([second.id, first.id])
    await db.orm.run(sql`DELETE FROM captures WHERE id = 'odd'`)

    // Another kind starts again; the text stays.
    const changed = unwrap(await capture.updateCapture(db, { id: second.id, kind: 'concept' }, at(2)))
    expect(changed).toMatchObject({ kind: 'concept', status: 'recognised', suggestions: [], text: 'halko' })

    unwrap(await capture.discardCapture(db, { id: first.id }, at(2)))
    unwrap(await capture.discardCapture(db, { id: first.id }, at(2)))
    expect(await capture.getCapture(db, { id: first.id }, at(2))).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await capture.updateCapture(db, { id: first.id, text: 'x' }, at(2))).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await capture.createCapture(db, { ...fields, text: 'x'.repeat(5001) }, at(2))).toMatchObject({ ok: false, error: { code: 'invalid' } })
  })

  it('REQ-009 accepting adds the note and its cards once, to "My words", to study at once', async () => {
    const db = await loaded()
    const { id } = unwrap(await capture.createCapture(db, { ...fields, status: 'ready' }, at(1)))
    expect(await count(db, 'notes', "origin = 'user'")).toBe(0)
    const input = { id, notes: [draft, { ...draft, lemma: 'liiteri' }], collectionId: null }
    const [a, b] = await Promise.all([capture.acceptCapture(db, input, at(1)), capture.acceptCapture(db, input, at(1))])
    expect(unwrap(b)).toEqual(unwrap(a))
    expect(unwrap(await capture.acceptCapture(db, input, at(2)))).toEqual(unwrap(a))
    expect(unwrap(a).map((n) => n.lemma)).toEqual([draft.lemma, 'liiteri'])
    expect(unwrap(a)[0]).toMatchObject({ origin: 'user', source: 'Captured', reviewStatus: 'needs-review', collections: [{ title: 'My words' }] })
    expect([await count(db, 'notes', "origin = 'user'"), await count(db, 'collections', "origin = 'user'")]).toEqual([2, 1])
    expect(unwrap(await capture.openCaptures(db, null, at(1)))).toEqual([])
    expect(unwrap(await library.listNotes(db, { track: null, collectionId: null, query: 'halkon', offset: 0 }, at(1))).total).toBe(2)
    const view = await start(db, at(2))
    expect([view.remaining, view.current!.noteId]).toEqual([2, unwrap(a)[0]!.id])

    // Manual entry is the user's own writing, and joins the same deck.
    const manual = unwrap(await capture.createCapture(db, { ...fields, text: 'pino', status: 'manual' }, at(1)))
    const added = unwrap(await capture.acceptCapture(db, { id: manual.id, notes: [{ ...draft, lemma: 'pino' }], collectionId: null }, at(1)))[0]!
    expect([added.reviewStatus, await count(db, 'collections', "origin = 'user'"), await count(db, 'collection_notes', `note_id = '${added.id}' AND position = 2`)]).toEqual(['reviewed', 1, 1])
    // Stopping the deck holds its new cards back.
    unwrap(await library.startCollection(db, { id: added.collections[0]!.id, started: false }, at(2)))
    expect(unwrap(await service.getToday(db, null, at(2))).fresh.fi).toBe(0)
  })

  it('REQ-024 a captured item counts as started, also in a chapter that is not', async () => {
    const db = await loaded()
    const alpha = unwrap(await library.listCollections(db, null, at(1)))[0]!
    const { id } = unwrap(await capture.createCapture(db, fields, at(1)))
    const added = unwrap(await capture.acceptCapture(db, { id, notes: [{ ...draft, cards: [card('flip', 'halko', 'log')] }], collectionId: alpha.id }, at(1)))[0]!
    expect(added.collections.map((c) => c.title)).toEqual(['Alpha'])
    const today = unwrap(await service.getToday(db, null, at(1)))
    const view = await start(db, at(1))
    expect([today.fresh.fi, view.remaining, view.current!.noteId]).toEqual([1, 1, added.id])
  })

  it('REQ-009 refuses a deck of the other language or one that is not there, and saves nothing', async () => {
    const db = await loaded()
    const alpha = unwrap(await library.listCollections(db, null, at(1)))[0]!
    const { id } = unwrap(await capture.createCapture(db, fields, at(1)))
    const before = await count(db, 'notes')
    const wrong = await capture.acceptCapture(db, { id, notes: [draft, { ...draft, track: 'en' }], collectionId: alpha.id }, at(1))
    const gone = await capture.acceptCapture(db, { id, notes: [draft], collectionId: crypto.randomUUID() }, at(1))
    const empty = await capture.acceptCapture(db, { id, notes: [{ ...draft, cards: [] }], collectionId: null }, at(1))
    expect([wrong, gone, empty].map((r) => !r.ok && r.error.code)).toEqual(['invalid', 'not_found', 'invalid'])
    expect(await count(db, 'notes')).toBe(before)
  })

  it('REQ-011 notes a recording once', async () => {
    const db = await loaded()
    const asset = { hash: 'a'.repeat(64), provider: 'say', voice: 'Satu', rate: 0.8, bytes: 10, createdAt: at(1) }
    await capture.recordAudio(db, asset)
    await capture.recordAudio(db, asset)
    expect(await count(db, 'audio_assets')).toBe(1)
  })
})
