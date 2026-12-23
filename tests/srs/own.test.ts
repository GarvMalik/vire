/** REQ-012: the user's own chapters, decks and confusion sets. */
import { afterAll, describe, expect, it } from 'vitest'
import { syncContent } from '~/db/content.server'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import { note, writeContent } from './content-fixtures'
import { at, cleanUp, rows, unwrap } from './helpers'
import { collectionId, studying } from './phase4-helpers'

afterAll(cleanUp)

const noteId = async (db: Db, lemma: string) => (await rows<{ id: string }>(db, `SELECT id FROM notes WHERE lemma = '${lemma}'`))[0]!.id
const make = async (db: Db, title: string, kind: 'chapter' | 'deck' = 'chapter') =>
  unwrap(await library.createCollection(db, { kind, track: 'fi', title, cefr: null, text: 'My idea.' }, at(1)))
const theirs = (db: Db) =>
  Promise.all(
    [
      `SELECT * FROM collections WHERE origin = 'user' ORDER BY id`,
      `SELECT cn.* FROM collection_notes cn JOIN collections c ON c.id = cn.collection_id WHERE c.origin = 'user' ORDER BY 1, 2`,
      `SELECT m.*, s.title FROM confusion_members m JOIN confusion_sets s ON s.id = m.set_id WHERE s.content_key IS NULL ORDER BY 1, 2`,
    ].map((q) => rows(db, q)),
  )

describe('own chapters', () => {
  it('REQ-012 are started from birth, hold notes, and can be renamed', async () => {
    const { db } = await studying()
    const mine = await make(db, 'Mine')
    expect(mine).toMatchObject({ key: null, started: true, total: 0, kind: 'chapter' })
    const note = unwrap(await library.setMembership(db, { noteId: await noteId(db, 'talo'), collectionId: mine.id, member: true }, at(1)))
    expect(note.collections.map((c) => c.title)).toEqual(['Alpha', 'Mine'])
    expect(unwrap(await library.getChapter(db, { id: mine.id }, at(1))).body?.idea).toBe('My idea.')
    const renamed = unwrap(await library.updateCollection(db, { id: mine.id, title: 'Renamed', cefr: 'B1.1', text: null }, at(1)))
    expect([renamed.title, renamed.cefr, renamed.total]).toEqual(['Renamed', 'B1.1', 2])
    const deck = await make(db, 'Deck', 'deck')
    expect(unwrap(await library.getChapter(db, { id: deck.id }, at(1))).intro).toBe('My idea.')
  })

  it('REQ-012 refuses to change supplied ones, or to take out a last membership', async () => {
    const { db } = await studying()
    const alpha = await collectionId(db, 'Alpha')
    const talo = await noteId(db, 'talo')
    expect((await library.updateCollection(db, { id: alpha, title: 'x', cefr: null, text: null }, at(1))).ok).toBe(false)
    expect((await library.setMembership(db, { noteId: talo, collectionId: alpha, member: false }, at(1))).ok).toBe(false)
    expect((await library.setMembership(db, { noteId: talo, collectionId: await collectionId(db, 'Beta'), member: true }, at(1))).ok).toBe(false)
    const mine = await make(db, 'Mine')
    await rows(db, `UPDATE collection_notes SET collection_id = '${mine.id}' WHERE note_id = '${talo}'`)
    expect((await library.setMembership(db, { noteId: talo, collectionId: mine.id, member: false }, at(1))).ok).toBe(false)
  })

  it('REQ-012 sets of the user’s own are made and changed, supplied ones are not, and a content update leaves all of it alone', async () => {
    const { db, folder, content } = await studying()
    const [mine, other] = [await make(db, 'Mine'), await make(db, 'Other', 'deck')]
    const alpha = await collectionId(db, 'Alpha')
    unwrap(await library.setMembership(db, { noteId: await noteId(db, 'talo'), collectionId: mine.id, member: true }, at(1)))
    let sets = unwrap(await library.saveConfusionSet(db, { id: null, title: 'My set', members: [mine.id, alpha] }, at(1)))
    const own = sets.find((s) => s.title === 'My set')!
    expect([own.origin, own.members.map((m) => m.title)]).toEqual(['user', ['Alpha', 'Mine']])
    sets = unwrap(await library.saveConfusionSet(db, { id: own.id, title: 'Renamed', members: [mine.id, other.id] }, at(1)))
    expect(sets.map((s) => [s.title, s.origin])).toEqual([['A or B', 'supplied'], ['Renamed', 'user']])
    const supplied = sets[0]!
    expect((await library.saveConfusionSet(db, { id: supplied.id, title: 'x', members: [mine.id, alpha] }, at(1))).ok).toBe(false)
    expect((await library.saveConfusionSet(db, { id: null, title: 'x', members: [mine.id, mine.id] }, at(1))).ok).toBe(false)
    expect(unwrap(await library.listConfusionSets(db, null, at(1)))).toEqual(sets)

    const before = await theirs(db)
    content.chapters[0]!.title = 'Alpha, rewritten'
    content.chapters[0]!.notes[0] = note('fi.verbs.alpha.new', 'uusi')
    content.chapters.reverse()
    writeContent(content, folder)
    expect((await syncContent(db, at(2), folder)).status).toBe('synced')
    expect(await theirs(db)).toEqual(before)
  })
})
