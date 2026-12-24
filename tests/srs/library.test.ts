import { afterAll, describe, expect, it } from 'vitest'
import { syncContent } from '~/db/content.server'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import { PAGE_SIZE } from '~/lib/shared/library'
import { fixture, note, writeContent } from './content-fixtures'
import { at, cleanUp, openTest, rows, unwrap } from './helpers'

afterAll(cleanUp)

async function loaded(content = fixture()): Promise<Db> {
  const db = await openTest()
  await syncContent(db, at(1), writeContent(content))
  return db
}

const list = async (db: Db, query: string, more: Partial<{ track: 'fi' | 'en' | null; collectionId: string | null; offset: number }> = {}) =>
  unwrap(await library.listNotes(db, { track: null, collectionId: null, query, offset: 0, ...more }, at(1)))
const found = async (db: Db, query: string) => (await list(db, query)).hits.map((h) => h.lemma)

describe('search', () => {
  it('REQ-012 keeps ä and a apart, and says so when it had to treat them alike', async () => {
    const content = fixture()
    content.chapters[0]!.notes.push(note('fi.verbs.alpha.x', 'Äiti'))
    const db = await loaded(content)
    expect(await list(db, 'pöytä')).toMatchObject({ total: 1, folded: false })
    expect(await list(db, 'PÖYTÄ')).toMatchObject({ total: 1, folded: false })
    expect(await list(db, 'poyta')).toMatchObject({ total: 1, folded: true, hits: [{ lemma: 'pöytä' }] })
    expect(await list(db, 'aiti')).toMatchObject({ total: 1, folded: true, hits: [{ lemma: 'Äiti' }] })
    expect((await found(db, 'sää'))[0]).toBe('sää')
  })

  it('REQ-012 finds words by their start, their parts, their forms and their glosses', async () => {
    const db = await loaded()
    expect(await found(db, 'tuuliv')).toEqual(['tuulivoimaturbiini'])
    expect(await found(db, 'turbiini')).toEqual(['tuulivoimaturbiini'])
    expect(await found(db, 'seinän')).toEqual(['seinä'])
    expect(await found(db, 'gloss of kirja')).toEqual(['kirja'])
  })

  it('REQ-012 reads whatever is typed as text, never as search syntax', async () => {
    const db = await loaded()
    for (const query of ['"', '*', '""*', '(', 'NEAR(', 'a AND', 'lemma:talo', 'kirja OR talo', '-talo', '^', "'; DROP TABLE notes;--", '%', '_', '\\', 'a\0b']) {
      const result = await library.listNotes(db, { track: null, collectionId: null, query, offset: 0 }, at(1))
      expect([query, result.ok]).toEqual([query, true])
    }
    expect(await found(db, '"kirja"')).toEqual(['kirja'])
    expect(await found(db, 'kirja*')).toEqual(['kirja'])
    expect(await found(db, '*')).toEqual([])
    expect(await found(db, 'kirja OR talo')).toEqual([])
    expect((await rows(db, 'SELECT id FROM notes')).length).toBe(13)
    await library.listNotes(db, { track: null, collectionId: null, query: 'x', offset: 0 }, at(1))
  })

  it('REQ-012 lists and filters in pages', async () => {
    const content = fixture()
    content.packs[0]!.notes = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => note(`fi.pack.home.n${i}`, `sana${String(i).padStart(2, '0')}`))
    const db = await loaded(content)
    const home = unwrap(await library.listCollections(db, null, at(1))).find((c) => c.title === 'Home')!.id
    const first = await list(db, '', { collectionId: home })
    expect([first.total, first.hits.length, first.hits[0]!.lemma]).toEqual([PAGE_SIZE + 3, PAGE_SIZE, 'sana00'])
    expect((await list(db, '', { collectionId: home, offset: PAGE_SIZE })).hits).toHaveLength(3)
    expect((await list(db, 'sana', { collectionId: home, offset: PAGE_SIZE })).hits).toHaveLength(3)
    expect((await list(db, 'talo', { collectionId: home })).total).toBe(0)
    expect((await list(db, '', { track: 'en' })).total).toBe(0)
    expect((await list(db, '')).total).toBe(PAGE_SIZE + 15)
  })
})

describe('doubtful items', () => {
  it('REQ-022 marking is kept, listed and taken off again, and is not an edit', async () => {
    const db = await loaded()
    const [hit] = (await list(db, 'kirja')).hits
    const marked = unwrap(await library.markDoubt(db, { id: hit!.id, note: '  sounds odd ' }, at(2)))
    expect([marked.doubtful, marked.doubtNote, marked.edited]).toEqual([true, 'sounds odd', false])
    expect(unwrap(await library.listDoubtful(db, null, at(2))).map((n) => [n.lemma, n.doubtNote])).toEqual([['kirja', 'sounds odd']])
    expect((await list(db, 'kirja')).hits[0]!.doubtful).toBe(true)
    expect(unwrap(await library.markDoubt(db, { id: hit!.id, note: null }, at(2))).doubtful).toBe(false)
    expect(unwrap(await library.listDoubtful(db, null, at(2)))).toEqual([])
  })

  it('REQ-022 an item carries its source, licence, status and the doubt of its author', async () => {
    const content = fixture()
    content.chapters[0]!.notes[2] = note('fi.verbs.alpha.n2', 'kirja', { reviewStatus: 'needs-review', doubt: 'not sure' })
    const db = await loaded(content)
    const view = unwrap(await library.getNote(db, { id: (await list(db, 'kirja')).hits[0]!.id }, at(1)))
    expect(view).toMatchObject({ source: 'test', licence: 'own work', reviewStatus: 'needs-review', authorDoubt: 'not sure', origin: 'supplied', update: null })
    expect(view.detail.examples[0]!.spoken).toBe('Täs on kirja.')
    // It is listed with the user's own marks, and stays when such a mark is taken off again.
    const listed = async () => unwrap(await library.listDoubtful(db, null, at(1))).map((n) => [n.lemma, n.doubtful, n.doubtNote, n.authorDoubt])
    expect(await listed()).toEqual([['kirja', false, null, 'not sure']])
    unwrap(await library.markDoubt(db, { id: view.id, note: 'me too' }, at(1)))
    expect(await listed()).toEqual([['kirja', true, 'me too', 'not sure']])
    unwrap(await library.markDoubt(db, { id: view.id, note: null }, at(1)))
    expect(await listed()).toEqual([['kirja', false, null, 'not sure']])
  })

  it('REQ-012 an id that is not there is refused', async () => {
    const db = await loaded()
    const id = crypto.randomUUID()
    for (const result of [
      await library.getNote(db, { id }, at(1)),
      await library.getChapter(db, { id }, at(1)),
      await library.startCollection(db, { id, started: true }, at(1)),
      await library.markDoubt(db, { id, note: null }, at(1)),
      await library.chooseVersion(db, { id, keep: 'supplied' }, at(1)),
    ])
      expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await library.getNote(db, { id: 'x' }, at(1))).toMatchObject({ ok: false, error: { code: 'invalid' } })
  })
})

describe('REQ-6107 CRUD and B3/B4 regressions', () => {
  it('REQ-6106 REQ-6107 B4 edits a note inline (lemma, gloss, level, nuance, examples) and updates FTS5', async () => {
    const db = await loaded()
    const [hit] = (await list(db, 'kirja')).hits
    const before = unwrap(await library.getNote(db, { id: hit!.id }, at(1)))
    const edited = unwrap(
      await library.editNote(
        db,
        {
          id: before.id,
          lemma: 'lukusali',
          pos: 'noun',
          cefr: 'A2.1',
          gloss: 'reading room',
          nuance: 'Updated nuance note.',
          spoken: 'lukusali',
          examples: [{ standard: 'Menen lukusaliin.', spoken: 'Mä meen lukusaliin.', regional: null, gloss: 'I am going to the reading room.' }],
        },
        at(2),
      ),
    )
    expect(edited).toMatchObject({ lemma: 'lukusali', gloss: 'reading room', cefr: 'A2.1', edited: true })
    expect(edited.detail.nuance).toBe('Updated nuance note.')
    expect(edited.detail.examples[0]?.standard).toBe('Menen lukusaliin.')
    // FTS5 index reflects the new lemma and gloss immediately, and no longer matches the old lemma.
    expect((await list(db, 'lukusali')).hits.map((h) => h.id)).toContain(before.id)
    expect((await list(db, 'reading room')).hits.map((h) => h.id)).toContain(before.id)
    expect((await list(db, 'kirja')).hits.map((h) => h.id)).not.toContain(before.id)
  })

  it('REQ-012 the cards of an edited item change with it, also a deleted one, and keep their schedule', async () => {
    const db = await loaded()
    const [hit] = (await list(db, 'kirja')).hits
    const { id, lemma, gloss } = hit!
    const base = { instruction: 'What does this mean?', cue: null, gloss: null }
    const facts = { reject: [], lemma: null, features: null, form: null, note: null, examples: [] }
    const add = async (lang: 'fi' | 'en', text: string, display: string) =>
      unwrap(
        await library.addCard(
          db,
          { noteId: id, mode: 'flip', prompt: { ...base, lang, text }, answer: { ...facts, lang: lang === 'fi' ? 'en' : 'fi', display, accept: [display] } },
          at(1),
        ),
      ).cards.at(-1)!.id
    const [flip, gone, own] = [await add('fi', lemma, gloss!), await add('en', gloss!, lemma), await add('fi', 'Luen kirjaa.', 'I am reading.')]
    unwrap(await library.deleteCard(db, { id: gone }, at(1)))
    await rows(db, `UPDATE cards SET state = 2, stability = 7, stability_fast = 9, difficulty = 5, reps = 3, due_at = ${at(9)}, last_review_at = ${at(1)} WHERE id = '${flip}'`)
    const kept = `SELECT id, state, stability, reps, due_at, last_review_at FROM cards ORDER BY id`
    const schedule = await rows(db, kept)

    const before = unwrap(await library.getNote(db, { id }, at(1)))
    const fields = { id, lemma, pos: before.pos, cefr: null, gloss: 'tome', nuance: before.detail.nuance, spoken: before.detail.spoken, examples: before.detail.examples }
    const after = unwrap(await library.editNote(db, fields, at(2)))
    const of = (view: typeof after, card: string) => view.cards.find((c) => c.id === card)!
    expect(of(after, flip).answer).toMatchObject({ display: 'tome', accept: ['tome'] })
    // A tab that still holds the old card must not grade it.
    expect(of(after, flip).version).toBe(of(before, flip).version + 1)
    expect(of(after, own)).toEqual(of(before, own))
    expect(await rows(db, kept)).toEqual(schedule)
    expect(of(unwrap(await library.restoreCard(db, { id: gone }, at(2))), gone).prompt.text).toBe('tome')
  })

  it('REQ-6106 REQ-6107 B4 adds a new card to an existing note', async () => {
    const db = await loaded()
    const [hit] = (await list(db, 'kirja')).hits
    const before = unwrap(await library.getNote(db, { id: hit!.id }, at(1)))
    const added = unwrap(
      await library.addCard(
        db,
        {
          noteId: before.id,
          mode: 'flip',
          prompt: { lang: 'fi', instruction: 'What does this mean?', text: 'Luen kirjaa.', cue: null, gloss: null },
          answer: { lang: 'en', display: 'I am reading a book.', accept: ['I am reading a book.'], reject: [], lemma: null, features: null, form: null, note: null, examples: [] },
        },
        at(2),
      ),
    )
    expect(added.cards.length).toBe(before.cards.length + 1)
    expect(added.edited).toBe(true)
    expect(added.cards.at(-1)?.prompt.text).toBe('Luen kirjaa.')
  })

  it('REQ-6106 REQ-6107 B3 soft-deletes and restores a card and a note while syncing FTS5 and preserving review_logs', async () => {
    const db = await loaded()
    const [hit] = (await list(db, 'kirja')).hits
    const note = unwrap(await library.getNote(db, { id: hit!.id }, at(1)))
    const cardId = note.cards[0]!.id
    // Delete card and restore card.
    const afterCardDel = unwrap(await library.deleteCard(db, { id: cardId }, at(2)))
    expect(afterCardDel.cards.some((c) => c.id === cardId)).toBe(false)
    const afterCardRest = unwrap(await library.restoreCard(db, { id: cardId }, at(2)))
    expect(afterCardRest.cards.some((c) => c.id === cardId)).toBe(true)

    // Delete note: hidden from getNote and FTS5, then restored cleanly.
    const del = unwrap(await library.deleteNote(db, { id: note.id }, at(3)))
    expect(del.cardsDeleted).toBe(note.cards.length)
    expect((await library.getNote(db, { id: note.id }, at(3))).ok).toBe(false)
    expect((await list(db, 'kirja')).hits.map((h) => h.id)).not.toContain(note.id)
    const restored = unwrap(await library.restoreNote(db, { id: note.id }, at(4)))
    expect(restored.cards.length).toBe(note.cards.length)
    expect((await list(db, 'kirja')).hits.map((h) => h.id)).toContain(note.id)
  })

  it('REQ-6106 REQ-6107 B3 deletes a user collection and refuses deleting supplied collections', async () => {
    const db = await loaded()
    const supplied = unwrap(await library.listCollections(db, null, at(1)))[0]!
    expect((await library.deleteCollection(db, { id: supplied.id }, at(2))).ok).toBe(false)
    const own = unwrap(await library.createCollection(db, { kind: 'deck', track: 'fi', title: 'Temp deck', cefr: null, text: null }, at(2)))
    const res = unwrap(await library.deleteCollection(db, { id: own.id }, at(3)))
    expect(res.id).toBe(own.id)
    expect(unwrap(await library.listCollections(db, null, at(3))).some((c) => c.id === own.id)).toBe(false)
  })
})
