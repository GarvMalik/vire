import { spawnSync } from 'node:child_process'
import { copyFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import * as fc from 'fast-check'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import type { z } from 'zod'
import { syncContent } from '~/db/content.server'
import * as library from '~/db/library-service.server'
import { cardContent } from '~/db/repo.server'
import { openDatabase, type Db } from '~/db/open.server'
import { seedStarter } from '~/db/starter.server'
import * as service from '~/db/study-service.server'
import type { NoteCard } from '~/lib/shared/content'
import type { ListNotesInput, NoteView } from '~/lib/shared/library'
import { card, chapter, fixture, note, writeContent, type Fixture } from './content-fixtures'
import { at, cardRow, cleanUp, grade, NO_CONTENT, openTest, rows, start, tempDir, undo, unwrap } from './helpers'

afterAll(cleanUp)
afterEach(() => vi.restoreAllMocks())

/** Opening runs the sync, as the app does. */
async function open(content: string, now = at(1), dir = tempDir()): Promise<Db> {
  process.env.VIRE_CONTENT_DIR = content
  try {
    return await openTest(dir, now)
  } finally {
    process.env.VIRE_CONTENT_DIR = NO_CONTENT
  }
}

const TABLES = ['collections', 'notes', 'collection_notes', 'cards', 'confusion_sets', 'confusion_members', 'settings', 'review_logs']
const dump = async (db: Db): Promise<Record<string, unknown>> =>
  Object.fromEntries(
    await Promise.all(TABLES.map(async (t): Promise<[string, unknown[]]> => [t, await rows(db, `SELECT * FROM ${t} ORDER BY rowid`)])),
  )
const contentCopies = (db: Db) => readdirSync(join(db.dir, 'backups')).filter((n) => n.endsWith('-content.db'))

const collectionId = async (db: Db, title: string) => unwrap(await library.listCollections(db, null, at(1))).find((c) => c.title === title)!.id
const startChapter = async (db: Db, title: string, started = true) =>
  unwrap(await library.startCollection(db, { id: await collectionId(db, title), started }, at(1)))
const noteNamed = async (db: Db, lemma: string): Promise<NoteView> => {
  const [row] = await rows<{ id: string }>(db, `SELECT id FROM notes WHERE lemma = '${lemma}'`)
  return unwrap(await library.getNote(db, { id: row!.id }, at(1)))
}

const SCHEDULE = 'state, schedule_status, stability, stability_fast, difficulty, due_at, last_review_at, reps, lapses, scheduled_days, learning_step, misses, success_days, first_rating'
const schedules = async (db: Db) =>
  Object.fromEntries((await rows<{ id: string }>(db, `SELECT id, ${SCHEDULE} FROM cards`)).map(({ id, ...rest }) => [id, rest]))

/** A database with the fixture in it, chapter Alpha started and three of its cards reviewed. */
async function studied(content = fixture()) {
  const folder = writeContent(content)
  const db = await open(folder)
  await startChapter(db, 'Alpha')
  let view = await start(db, at(1))
  for (let i = 0; i < 3; i++) view = await grade(db, view, 3, at(1, 10, i))
  return { db, folder, content }
}

/** Writes the changed content and syncs it into the running database. */
const update = (db: Db, folder: string, content: Fixture, change: (c: Fixture) => void, now = at(2)) => {
  change(content)
  writeContent(content, folder)
  return syncContent(db, now, folder)
}

describe('content sync', () => {
  it('REQ-026 loads chapters, packs and confusion sets in the order of the manifest, and nothing is started', async () => {
    const db = await open(writeContent(fixture()))
    const list = unwrap(await library.listCollections(db, null, at(1)))
    expect(list.map((c) => [c.title, c.kind, c.started, c.total, c.settled])).toEqual([
      ['Alpha', 'chapter', false, 12, 0],
      ['Beta', 'chapter', false, 12, 0],
      ['Home', 'deck', false, 2, 0],
    ])
    const alpha = unwrap(await library.getChapter(db, { id: list[0]!.id }, at(1)))
    expect([alpha.body!.idea, alpha.related.map((r) => r.title), alpha.notes.map((n) => n.lemma).slice(0, 2)]).toEqual([
      'The idea.',
      ['Beta'],
      ['talo', 'pöytä'],
    ])
    const home = unwrap(await library.getChapter(db, { id: list[2]!.id }, at(1)))
    expect([alpha.intro, home.key, home.intro, home.body]).toEqual([null, 'fi.pack.home', 'Words.', null])
    expect((await rows(db, 'SELECT * FROM confusion_members')).length).toBe(2)
    expect((await rows(db, "SELECT * FROM search_words WHERE search_words MATCH 'täs'")).length).toBe(13)
  })

  it('REQ-012 running it twice changes nothing, and takes no backup', async () => {
    const { db, folder } = await studied()
    const before = await dump(db)
    expect((await syncContent(db, at(2), folder)).status).toBe('unchanged')
    // Also when the stored hash is gone and every item is compared again.
    await rows(db, "DELETE FROM settings WHERE key = 'content'")
    expect(await syncContent(db, at(2), folder)).toMatchObject({ status: 'synced', added: 0, replaced: 0, kept: 0, retired: 0 })
    expect(await dump(db)).toEqual(before)
    expect(contentCopies(db)).toEqual([])
  })

  it('REQ-012 an unedited item is replaced after a backup, keeping its schedule, and an open tab is refused', async () => {
    const { db, folder, content } = await studied()
    const view = await start(db, at(2))
    const before = await schedules(db)
    const report = await update(db, folder, content, (c) => {
      for (const n of c.chapters[0]!.notes) n.cards = n.cards.map((x) => ({ ...x, prompt: { ...x.prompt, instruction: 'Answer again' } }))
    })
    expect(report).toMatchObject({ status: 'synced', replaced: 6, kept: 0, retired: 0 })
    expect(await schedules(db)).toEqual(before)
    expect(contentCopies(db)).toHaveLength(1)
    const stale = await service.gradeCard(db, { sessionId: view.sessionId, attemptId: crypto.randomUUID(), cardId: view.current!.id, version: view.current!.version, grade: 3, durationMs: 1, answerText: null }, at(2))
    expect(stale).toMatchObject({ ok: false, error: { code: 'stale_card' } })
  })

  it('REQ-012 a card the user deleted does not come back with a new wording, and can still be brought back', async () => {
    const { db, folder, content } = await studied()
    const talo = await noteNamed(db, 'talo')
    const [gone, other] = talo.cards
    unwrap(await library.deleteCard(db, { id: gone!.id }, at(1)))
    const count = async () => (await rows(db, `SELECT id FROM cards WHERE note_id = '${talo.id}'`)).length
    const before = await count()
    const report = await update(db, folder, content, (c) => {
      const [n] = c.chapters[0]!.notes
      n!.cards = n!.cards.map((x) => ({ ...x, prompt: { ...x.prompt, instruction: 'Answer again' } }))
    })
    expect(report).toMatchObject({ replaced: 1, retired: 0 })
    expect(await count()).toBe(before)
    expect((await noteNamed(db, 'talo')).cards.map((c) => [c.id, c.prompt.instruction])).toEqual([[other!.id, 'Answer again']])
    // It is no longer in the course, and then it is again.
    const [cards] = [content.chapters[0]!.notes[0]!.cards]
    await update(db, folder, content, (c) => void (c.chapters[0]!.notes[0]!.cards = cards.slice(1)), at(3))
    await update(db, folder, content, (c) => void (c.chapters[0]!.notes[0]!.cards = cards), at(4))
    expect((await noteNamed(db, 'talo')).cards.map((c) => c.id)).toEqual([other!.id])
    unwrap(await library.restoreCard(db, { id: gone!.id }, at(5)))
    expect((await noteNamed(db, 'talo')).cards.map((c) => [c.id, c.prompt.instruction])).toContainEqual([gone!.id, 'Answer again'])
  })

  it('REQ-012 an edited item is kept with the new version beside it, and either can be chosen', async () => {
    const { db, folder, content } = await studied()
    const edit = async (lemma: string) => {
      const [first] = (await noteNamed(db, lemma)).cards
      unwrap(await service.editCard(db, { cardId: first!.id, version: first!.version, prompt: { ...first!.prompt, text: 'mine' }, answer: first!.answer }, at(1)))
    }
    await edit('talo')
    await edit('pöytä')
    const before = await schedules(db)
    const report = await update(db, folder, content, (c) => {
      for (const n of c.chapters[0]!.notes.slice(0, 2)) n.gloss = `new ${n.lemma}`
    })
    expect(report).toMatchObject({ replaced: 0, kept: 2 })
    const talo = await noteNamed(db, 'talo')
    expect([talo.gloss, talo.cards[0]!.prompt.text, talo.edited, talo.update!.gloss]).toEqual(['gloss of talo', 'mine', true, 'new talo'])

    const mine = unwrap(await library.chooseVersion(db, { id: talo.id, keep: 'mine' }, at(2)))
    expect([mine.gloss, mine.cards[0]!.prompt.text, mine.update]).toEqual(['gloss of talo', 'mine', null])
    const table = await noteNamed(db, 'pöytä')
    const supplied = unwrap(await library.chooseVersion(db, { id: table.id, keep: 'supplied' }, at(2)))
    expect([supplied.gloss, supplied.cards[0]!.prompt.text, supplied.edited, supplied.update]).toEqual(['new pöytä', 'pöytä', false, null])
    expect(supplied.cards.map((c) => c.id)).toEqual(table.cards.map((c) => c.id))
    expect(supplied.cards[0]!.version).toBe(table.cards[0]!.version + 1)
    expect(await schedules(db)).toEqual(before)
    // Sending a choice again changes nothing, and the choice survives the next start.
    expect(unwrap(await library.chooseVersion(db, { id: table.id, keep: 'supplied' }, at(2)))).toEqual(supplied)
    await rows(db, "DELETE FROM settings WHERE key = 'content'")
    await syncContent(db, at(3), folder)
    expect((await noteNamed(db, 'talo')).update).toBeNull()
  })

  it('R7.2.4 another word on who has read an item offers no new version of one that was edited, and moves no schedule', async () => {
    const { db, folder, content } = await studied()
    const [first] = (await noteNamed(db, 'talo')).cards
    unwrap(await service.editCard(db, { cardId: first!.id, version: first!.version, prompt: { ...first!.prompt, text: 'mine' }, answer: first!.answer }, at(1)))
    const before = await schedules(db)
    const versions = () => rows(db, 'SELECT id, version, prompt FROM cards ORDER BY id')
    const cards = await versions()
    const unread = (c: typeof content) => {
      for (const n of c.chapters[0]!.notes.slice(0, 2)) n.reviewStatus = 'needs-review'
    }
    expect(await update(db, folder, content, unread)).toMatchObject({ replaced: 1, kept: 0, retired: 0 })
    const talo = await noteNamed(db, 'talo')
    expect([talo.reviewStatus, talo.edited, talo.update, talo.cards[0]!.prompt.text]).toEqual(['needs-review', true, null, 'mine'])
    expect((await noteNamed(db, 'pöytä')).reviewStatus).toBe('needs-review')
    // A person has read both. The user's own words are not what they read.
    await update(db, folder, content, (c) => {
      for (const n of c.chapters[0]!.notes.slice(0, 2)) Object.assign(n, { reviewStatus: 'reviewed', detail: { ...n.detail, readBy: 'person' } })
    })
    const [mine, theirs] = [await noteNamed(db, 'talo'), await noteNamed(db, 'pöytä')]
    expect([mine.reviewStatus, mine.detail.readBy, mine.update]).toEqual(['needs-review', undefined, null])
    expect([theirs.reviewStatus, theirs.detail.readBy]).toEqual(['reviewed', 'person'])
    expect(await schedules(db)).toEqual(before)
    expect(await versions()).toEqual(cards)
    // A real change is still offered.
    expect(await update(db, folder, content, (c) => void (c.chapters[0]!.notes[0]!.gloss = 'new talo'))).toMatchObject({ kept: 1 })
    expect((await noteNamed(db, 'talo')).update?.gloss).toBe('new talo')
  })

  it('R7.1.5 R7.1.7 an edited item is judged and heard by the supplied version that waits, and never called safe once that is declined', async () => {
    const { db, folder, content } = await studied()
    for (const lemma of ['talo', 'pöytä']) {
      const { cards } = await noteNamed(db, lemma)
      unwrap(await service.editCard(db, { cardId: cards[0]!.id, version: cards[0]!.version, prompt: { ...cards[0]!.prompt, text: 'mine' }, answer: cards[0]!.answer }, at(1)))
    }
    await update(db, folder, content, (c) => {
      const [talo, table] = c.chapters[0]!.notes
      talo!.detail = { ...talo!.detail, region: 'american', rudeness: 'rude', tier: 1 }
      table!.gloss = 'new'
    })
    const listed = async (more: Partial<z.input<typeof ListNotesInput>>) => unwrap(await library.listNotes(db, { track: null, collectionId: null, query: '', offset: 0, ...more }, at(2))).hits.map((h) => h.lemma)
    expect(await listed({ rudeness: 'rude' })).toEqual(['talo'])
    expect(await listed({ region: 'american', tier: 1 })).toEqual(['talo'])
    const safe = await listed({ rudeness: 'safe' })
    expect(safe).not.toContain('talo')
    expect(safe).toContain('pöytä')
    const regions = async () => rows<{ id: string; card: string }>(db, "SELECT n.id, c.id AS card FROM notes n JOIN cards c ON c.note_id = n.id WHERE n.lemma = 'talo'").then(async ([r]) => (await cardContent(db.orm, r!.card))?.region)
    expect(await regions()).toBe('american')

    // The user keeps their own version. What the course says of it is gone, so nothing may call it safe.
    unwrap(await library.chooseVersion(db, { id: (await noteNamed(db, 'talo')).id, keep: 'mine' }, at(2)))
    expect(await listed({ rudeness: 'safe' })).not.toContain('talo')
    expect(await regions()).toBeNull()
  })

  it('REQ-012 a removed card is suspended or deleted, a reordered one keeps its schedule, and a returned one comes back', async () => {
    const content = fixture()
    content.chapters[0]!.notes[0]!.cards = [card('typed', 'one', '1'), card('typed', 'two', '2'), card('typed', 'three', '3')]
    const { db, folder } = await studied(content)
    const id = (await noteNamed(db, 'talo')).id
    const texts = async () =>
      rows<{ id: string; prompt: string; suspended_at: number | null; deleted_at: number | null; reps: number }>(
        db,
        `SELECT id, json_extract(prompt, '$.text') AS prompt, suspended_at, deleted_at, reps FROM cards WHERE note_id = '${id}' ORDER BY rowid`,
      )
    const first = await texts()
    expect(first.map((c) => c.reps)).toEqual([1, 0, 0])
    const cards = (list: NoteCard[]) => update(db, folder, content, (c) => (c.chapters[0]!.notes[0]!.cards = list))

    // Reordered, one removed, one added. "one" has been reviewed; "two" has not.
    await cards([card('typed', 'four', '4'), card('typed', 'three', '3'), card('typed', 'one', '1')])
    let now = await texts()
    expect((await noteNamed(db, 'talo')).cards.filter((c) => !c.suspended).map((c) => c.prompt.text)).toEqual(['four', 'three', 'one'])
    // "four" took the place left by "two".
    expect(now.map((c) => [c.id === first[0]!.id, c.prompt])).toEqual([[true, 'one'], [false, 'four'], [false, 'three']])

    await cards([card('typed', 'three', '3')])
    now = await texts()
    expect(now.map((c) => [c.prompt, c.suspended_at !== null, c.deleted_at !== null])).toEqual([
      ['one', true, false],
      ['four', false, true],
      ['three', false, false],
    ])
    await cards([card('typed', 'one', '1'), card('typed', 'three', '3')])
    now = await texts()
    expect(now.map((c) => [c.id, c.suspended_at, c.deleted_at, c.reps])[0]).toEqual([first[0]!.id, null, null, 1])
    expect(now).toHaveLength(3)
  })

  it('REQ-012 whatever is done to the order and number of cards, a card with the same text keeps its schedule', async () => {
    const all = ['a', 'b', 'c', 'd'].map((x) => card('typed', x, x))
    const content = fixture()
    content.chapters[0]!.notes[0]!.cards = all
    const { db, folder } = await studied(content)
    const id = (await noteNamed(db, 'talo')).id
    const byText = async () => {
      const found = await rows<{ id: string; text: string }>(db, `SELECT id, json_extract(prompt, '$.text') AS text FROM cards WHERE note_id = '${id}' AND withdrawn_at IS NULL AND deleted_at IS NULL`)
      return new Map(found.map((c) => [c.text, c.id]))
    }
    const reviewed = (await byText()).get('a')!
    const schedule = await cardRow(db, reviewed)
    await fc.assert(
      fc.asyncProperty(fc.shuffledSubarray(all, { minLength: 1 }), async (list) => {
        const before = await byText()
        await update(db, folder, content, (c) => (c.chapters[0]!.notes[0]!.cards = list))
        const after = await byText()
        expect([...after.keys()].sort()).toEqual(list.map((c) => c.prompt.text).sort())
        for (const [text, cardId] of after) if (before.has(text)) expect(cardId).toBe(before.get(text))
        const moves = ['place', 'suspended_at', 'withdrawn_at', 'prompt', 'answer']
        const unmoved = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => !moves.includes(k)))
        const current = await cardRow(db, reviewed)
        expect(unmoved(current)).toEqual(unmoved(schedule))
        expect(current.suspended_at === null || !list.some((c) => c.prompt.text === 'a')).toBe(true)
      }),
      { numRuns: 15 },
    )
  })

  it('REQ-012 a renamed chapter keeps its id, start and cards, and a moved note follows its file', async () => {
    const { db, folder, content } = await studied()
    const before = [await collectionId(db, 'Alpha'), await schedules(db)]
    await update(db, folder, content, (c) => {
      c.chapters[0]!.title = 'Alpha renamed'
      c.chapters[1]!.notes.push(c.chapters[0]!.notes.pop()!)
      c.chapters[0]!.notes.push(note('fi.verbs.alpha.n9', 'katto'))
      c.chapters.reverse()
    })
    const list = unwrap(await library.listCollections(db, null, at(2)))
    expect(list.map((c) => c.title)).toEqual(['Beta', 'Alpha renamed', 'Home'])
    expect([list[1]!.id, list[1]!.started]).toEqual([before[0], true])
    expect((await noteNamed(db, 'seinä')).collections.map((c) => c.title)).toEqual(['Beta'])
    expect((await noteNamed(db, 'katto')).collections.map((c) => c.title)).toEqual(['Alpha renamed'])
    expect(await schedules(db)).toMatchObject(before[1] as Record<string, unknown>)
  })

  it('REQ-026 an item that is no longer supplied stays', async () => {
    const { db, folder, content } = await studied()
    const report = await update(db, folder, content, (c) => {
      // One chapter is replaced by another, and the pack's only word by another.
      c.chapters[1] = chapter('fi.verbs.gamma', 'Gamma', ['a', 'b', 'c', 'd', 'e', 'f'])
      c.packs[0]!.notes = [note('fi.pack.home.matto', 'matto')]
    })
    expect(report).toMatchObject({ status: 'synced', added: 7, retired: 0, broken: [] })
    const list = unwrap(await library.listCollections(db, null, at(2)))
    expect(Object.fromEntries(list.map((c) => [c.title, c.total]))).toEqual({ Alpha: 12, Beta: 12, Gamma: 12, Home: 4 })
    expect((await noteNamed(db, 'lamppu')).cards).toHaveLength(2)
  })

  it('REQ-026 a file that does not parse is skipped and named, at every start, and the app still opens', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const folder = writeContent(fixture())
    writeFileSync(join(folder, 'chapters/fi.verbs.beta.json'), '{ not json')
    const db = await open(folder)
    expect(unwrap(await library.listCollections(db, null, at(1))).map((c) => c.title)).toEqual(['Alpha', 'Home'])
    expect(error.mock.calls.join('\n')).toContain('chapters/fi.verbs.beta.json')
    error.mockClear()
    expect(await syncContent(db, at(1), folder)).toMatchObject({ status: 'unchanged', broken: [expect.stringContaining('fi.verbs.beta') as string] })
    expect(error).toHaveBeenCalled()
    writeContent(fixture(), folder)
    expect((await syncContent(db, at(1), folder)).added).toBe(6)
    writeFileSync(join(folder, 'manifest.json'), 'nothing')
    expect((await syncContent(db, at(2), folder)).status).toBe('failed')
  })

  it('REQ-001 a process killed during the sync leaves the database as it was', async () => {
    const { db, folder, content } = await studied()
    const before = await dump(db)
    await db.close()
    content.chapters[0]!.notes.forEach((n) => (n.gloss = 'new'))
    content.chapters.push({ ...content.chapters[1]!, key: 'fi.verbs.gamma', title: 'Gamma', notes: content.chapters[1]!.notes.map((n) => ({ ...n, key: n.key.replace('beta', 'gamma') })) })
    writeContent(content, folder)

    const script = join(tempDir(), 'sync.mts')
    const from = (file: string) => JSON.stringify(resolve('src/db', file))
    writeFileSync(
      script,
      `import { openDatabase } from ${from('open.server.ts')}
       import { syncContent } from ${from('content.server.ts')}
       const [dir, folder] = process.argv.slice(2)
       const db = await openDatabase({ mode: 'test', dir, now: ${at(2)}, contentDir: ${JSON.stringify(NO_CONTENT)} })
       await syncContent(db, ${at(2)}, folder, () => process.kill(process.pid, 'SIGKILL'))`,
    )
    const child = spawnSync(resolve('node_modules/.bin/tsx'), [script, db.dir, folder], { encoding: 'utf8', timeout: 30_000 })
    expect([child.stderr, child.status === 0]).toEqual(['', false])

    const again = await openTest(db.dir, at(2, 11))
    expect(await dump(again)).toEqual(before)
    expect(await syncContent(again, at(2, 12), folder)).toMatchObject({ status: 'synced', added: 6, replaced: 6 })
  }, 40_000)

  it('REQ-026 with an empty content folder there are exactly the twelve starter cards, and they are started', async () => {
    const db = await openTest()
    expect(await seedStarter(db, at(1))).toBeGreaterThan(0)
    expect(await seedStarter(db, at(1))).toBe(0)
    expect((await rows(db, 'SELECT id FROM notes')).length).toBe(12)
    expect(unwrap(await library.listCollections(db, null, at(1))).every((c) => c.started)).toBe(true)
    expect((await start(db, at(1))).current).not.toBeNull()
  })

  it('REQ-026 with content there, no starter notes are added', async () => {
    const db = await open(writeContent(fixture()))
    expect(await seedStarter(db, at(1))).toBe(0)
  })
})

describe('new cards', () => {
  const offered = async (db: Db, now = at(1)) => {
    const today = unwrap(await service.getToday(db, null, now))
    const view = await start(db, now)
    expect(today.fresh.fi + today.due.fi).toBe(view.remaining)
    return view
  }

  it('REQ-024 come only from started chapters, in the order of the manifest, and stopping holds them back', async () => {
    const db = await open(writeContent(fixture()))
    expect((await offered(db)).remaining).toBe(0)
    await startChapter(db, 'Home')
    await startChapter(db, 'Beta')
    const view = await offered(db)
    expect([view.remaining, view.current!.collection]).toEqual([7, 'Beta'])
    await startChapter(db, 'Alpha')
    unwrap(await service.endSession(db, { sessionId: view.sessionId }, at(1)))
    const all = await offered(db)
    expect([all.remaining, all.current!.collection]).toEqual([10, 'Alpha'])

    // Stopping while a session runs takes its new cards out of it, and keeps what has been seen.
    const next = await grade(db, all, 1, at(1))
    await startChapter(db, 'Alpha', false)
    await startChapter(db, 'Beta', false)
    await startChapter(db, 'Home', false)
    const after = unwrap(await service.getSession(db, { sessionId: next.sessionId }, at(1, 11)))
    expect([after.remaining, after.current!.id]).toEqual([1, all.current!.id])
  })

  it('REQ-024 a note in two collections is offered once, under the started one', async () => {
    const content = fixture()
    content.packs[0]!.notes.push(content.chapters[0]!.notes[0]!)
    const db = await open(writeContent(content))
    await startChapter(db, 'Home')
    expect((await offered(db)).remaining).toBe(2)
    await startChapter(db, 'Alpha')
    expect((await noteNamed(db, 'talo')).collections.map((c) => c.title)).toEqual(['Alpha', 'Home'])
  })

  it('REQ-006 cards of every mode are counted, now that the study view shows all six', async () => {
    const content = fixture()
    content.chapters[0]!.notes[0]!.cards = [card('decide', 'only', 'x')]
    const db = await open(writeContent(content))
    const alpha = await startChapter(db, 'Alpha')
    expect(alpha.total).toBe(11)
    expect((await offered(db)).remaining).toBe(6)
    expect((await noteNamed(db, 'talo')).cards).toHaveLength(1)
  })
})

describe('a Phase 2 database', () => {
  it('REQ-001 migrates with every schedule, log and trigger intact', async () => {
    // Made by the Phase 2 code: the starter notes, eight grades, one undone, and a note of the user's own.
    const dir = tempDir()
    copyFileSync('tests/srs/fixtures/phase2.sqlite', join(dir, 'vire.db'))
    const { connect } = await import('~/db/migrate.server')
    const old = connect(join(dir, 'vire.db'))
    const read = async (query: string) => (await old.execute(query)).rows.map((r) => ({ ...r }))
    const before = {
      cards: await read('SELECT * FROM cards ORDER BY id'),
      logs: await read('SELECT * FROM review_logs ORDER BY rowid'),
      notes: await read('SELECT * FROM notes ORDER BY id'),
      sessions: await read('SELECT * FROM sessions ORDER BY id'),
      triggers: await read("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name"),
    }
    expect((await read('PRAGMA table_info(collections)')).map((c) => c.name)).not.toContain('started_at')
    old.close()
    expect([before.logs.length, before.cards.filter((c) => c.state !== 0).length]).toEqual([8, 6])

    const db = await openDatabase({ mode: 'test', dir, now: at(1, 12), contentDir: writeContent(fixture()) })
    try {
      expect(readdirSync(join(dir, 'backups')).filter((n) => n.endsWith('-migration.db'))).toHaveLength(1)
      const kept = async (query: string) => (await rows(db, query)).map((r) => ({ ...r }))
      const only = (table: Record<string, unknown>[], now: Record<string, unknown>[]) =>
        table.map((row) => Object.fromEntries(Object.keys(row).map((k) => [k, now.find((n) => n.id === row.id)?.[k]])))
      expect(only(before.cards, await kept('SELECT * FROM cards'))).toEqual(before.cards)
      expect(only(before.notes, await kept('SELECT * FROM notes'))).toEqual(before.notes)
      const afterLogs = await kept('SELECT * FROM review_logs ORDER BY rowid')
      expect(afterLogs).toHaveLength(before.logs.length)
      expect(only(before.logs, afterLogs)).toEqual(before.logs)
      expect(afterLogs.every((l) => l.epoch_id === 1)).toBe(true)
      expect(only(before.sessions, await kept('SELECT * FROM sessions'))).toEqual(before.sessions)
      // 0003 adds one column to sessions, empty in every old row, and rebuilds nothing.
      expect(await kept('SELECT DISTINCT confusion_set_id FROM sessions')).toEqual([{ confusion_set_id: null }])
      const afterTriggers = await kept("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name")
      const guards = before.triggers.filter((tr) => typeof tr.name === 'string' && tr.name.startsWith('review_logs_'))
      expect(guards).toHaveLength(3)
      for (const prev of guards) expect(afterTriggers).toContainEqual(prev)
      // 0006 replaces the two that fill the search indexes, and none is lost.
      for (const prev of before.triggers) expect(afterTriggers.map((tr) => tr.name)).toContain(prev.name)
      expect(afterTriggers.some((tr) => tr.name === 'review_logs_no_update_epoch')).toBe(true)

      const list = unwrap(await library.listCollections(db, null, at(1, 12)))
      expect(list.filter((c) => c.started).map((c) => c.title)).toContain('Mine')
      expect(list.filter((c) => !c.started).map((c) => c.title)).toEqual(['Alpha', 'Beta', 'Home'])
      // Old rows have no detail and still read.
      expect((await library.noteView(db.orm, 'mynote'))!.detail.examples).toEqual([])
      expect(unwrap(await library.listNotes(db, { track: null, collectionId: null, query: 'halkoja', offset: 0 }, at(1))).total).toBe(1)

      const open = await start(db, at(1, 12))
      const undone = unwrap(await undo(db, open, at(1, 12)))
      expect(undone.done).toBe(open.done - 1)
      await grade(db, undone, 3, at(1, 12, 1))
    } finally {
      await db.close()
    }
  })
})

describe('Phase 6.4 real curriculum invariants', () => {
  it('REQ-6401..6404 verifies >= 150 listen cards, all 18 packs, unique note keys, and consecutive syncContent idempotency', async () => {
    const contentDir = resolve('src/content')
    const { readContent } = await import('~/content/read.server')
    const { content, problems } = readContent(contentDir)
    expect(problems).toEqual([])

    // All 18 baseline packs preserved plus Batch 1 Phase 7.5 thematic sub-packs (22 packs total).
    const packKeys = content.packs.map((p) => p.key)
    expect(packKeys).toHaveLength(22)
    for (const customPack of [
      'en.pack.idioms',
      'en.pack.c1-swaps',
      'en.pack.slang-british',
      'en.pack.slang-american',
      'en.pack.slang-genz',
      'en.pack.rare-finds',
      'en.pack.slang-british-daily',
      'en.pack.slang-american-daily',
      'en.pack.slang-genz-social',
      'en.pack.idioms-everyday',
    ]) {
      expect(packKeys).toContain(customPack)
    }

    // Zero duplicate note keys, zero empty fronts/backs, and >= 150 listening cards.
    const allNotes = [...content.chapters.flatMap((c) => c.notes), ...content.packs.flatMap((p) => p.notes)]
    const keys = allNotes.map((n) => n.key)
    expect(new Set(keys).size).toBe(keys.length)

    let listenCards = 0
    for (const n of allNotes) {
      for (const c of n.cards) {
        expect(c.prompt.text.trim().length).toBeGreaterThan(0)
        expect(c.answer.display.trim().length).toBeGreaterThan(0)
        if (c.mode === 'listen') listenCards++
      }
    }
    expect(listenCards).toBeGreaterThanOrEqual(150)

    // Consecutive syncContent runs on live src/content produce 0 duplicates and invariant FSRS schedules.
    const db = await open(contentDir)
    const notesBefore = (await rows<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM notes'))[0]?.count
    const cardsBefore = (await rows<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM cards'))[0]?.count
    await startChapter(db, 'Time spans and measures (osma)')
    const session = await start(db, at(1))
    await grade(db, session, 3, at(1, 10, 0))
    const schedBefore = await schedules(db)
    const logsBefore = await rows<{ id: string; rating: number; epoch_id: number }>(db, 'SELECT id, rating, epoch_id FROM review_logs ORDER BY rowid')
    const epochsBefore = await rows<{ id: number; started_at: number; ended_at: number | null }>(db, 'SELECT id, started_at, ended_at FROM study_epochs ORDER BY id')
    // Mark English notes as user-edited to verify R7.5.4 and R8.1.2 preserve user edits and review statuses across repeated syncContent.
    await rows(db, "UPDATE notes SET lemma = 'custom mate', edited_at = 123456 WHERE content_key = 'en.slang-british-daily.mate'")
    await rows(db, "UPDATE notes SET lemma = 'custom corroborate', edited_at = 123456 WHERE content_key = 'en.precision.corroborate'")

    await rows(db, "DELETE FROM settings WHERE key = 'content'")
    const resync = await syncContent(db, at(2), contentDir)
    expect(resync).toMatchObject({ status: 'synced', added: 0, replaced: 0, kept: 0, retired: 0 })
    const notesAfter = (await rows<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM notes'))[0]?.count
    const cardsAfter = (await rows<{ count: number }>(db, 'SELECT COUNT(*) AS count FROM cards'))[0]?.count
    expect(notesAfter).toBe(notesBefore)
    expect(cardsAfter).toBe(cardsBefore)
    expect(await schedules(db)).toEqual(schedBefore)
    expect(await rows(db, 'SELECT id, rating, epoch_id FROM review_logs ORDER BY rowid')).toEqual(logsBefore)
    expect(await rows(db, 'SELECT id, started_at, ended_at FROM study_epochs ORDER BY id')).toEqual(epochsBefore)
    expect((await rows<{ lemma: string }>(db, "SELECT lemma FROM notes WHERE content_key = 'en.slang-british-daily.mate'"))[0]?.lemma).toBe('custom mate')
    expect((await rows<{ lemma: string }>(db, "SELECT lemma FROM notes WHERE content_key = 'en.precision.corroborate'"))[0]?.lemma).toBe('custom corroborate')
    expect((await rows<{ review_status: string }>(db, "SELECT review_status FROM notes WHERE content_key = 'en.precision.bolster'"))[0]?.review_status).toBe('needs-review')
  })
})

describe('pictures', () => {
  const pictured = (c: Fixture) => void (c.chapters[0]!.notes[0]!.detail.picture = 'talo')

  it('REQ-029 a picture that comes with an update changes no card, no schedule and no other item', async () => {
    const { db, folder, content } = await studied()
    const before = await dump(db)
    const report = await update(db, folder, content, pictured)
    expect(report).toMatchObject({ added: 0, replaced: 1, kept: 0, retired: 0 })
    const after = await dump(db)
    expect(after.cards).toEqual(before.cards)
    expect(after.review_logs).toEqual(before.review_logs)
    expect((await noteNamed(db, 'talo')).detail.picture).toBe('talo')
    expect('picture' in (await noteNamed(db, 'kirja')).detail).toBe(false)
  })

  it('REQ-029 comes with the card, beside the answer', async () => {
    const content = fixture()
    pictured(content)
    const db = await open(writeContent(content))
    await startChapter(db, 'Alpha')
    const view = await start(db, at(1))
    expect([view.current, view.upcoming].map((c) => c && [c.answer.display.includes('talo'), c.picture])).toEqual([[true, 'talo'], [false, null]])
    expect(JSON.stringify(view.current?.prompt)).not.toContain('picture')
  })

  it('REQ-029 stays when an item is edited, and goes when its word changes', async () => {
    const content = fixture()
    pictured(content)
    const db = await open(writeContent(content))
    const talo = await noteNamed(db, 'talo')
    const fields = { id: talo.id, lemma: 'talo', pos: 'noun', cefr: talo.cefr, gloss: 'a house', nuance: '', spoken: 'talo', examples: talo.detail.examples }
    expect(unwrap(await library.editNote(db, fields, at(1))).detail.picture).toBe('talo')
    expect('picture' in unwrap(await library.editNote(db, { ...fields, lemma: 'mökki' }, at(1))).detail).toBe(false)
  })

  it('R7.1.7 a card says where its item belongs, for the voice', async () => {
    const content = fixture()
    pictured(content)
    const db = await open(writeContent(content))
    await startChapter(db, 'Alpha')
    expect((await start(db, at(1))).current).toMatchObject({ picture: 'talo', region: null })
    // What cannot be read costs only itself.
    await db.orm.run(`UPDATE notes SET data = '{"detail":{"picture":"../x","region":"american"}}' WHERE lemma = 'talo'`)
    expect((await start(db, at(1))).current).toMatchObject({ picture: null, region: 'american' })
    await db.orm.run(`UPDATE notes SET data = '{"detail":{"picture":"talo","region":"mars"}}' WHERE lemma = 'talo'`)
    expect((await start(db, at(1))).current).toMatchObject({ picture: 'talo', region: null })
  })

  it('REQ-029 an item whose data cannot be read loses its picture, not its review', async () => {
    const content = fixture()
    pictured(content)
    const db = await open(writeContent(content))
    await startChapter(db, 'Alpha')
    for (const data of ['{}', '{"detail":{"picture":"../x"}}']) {
      await db.orm.run(`UPDATE notes SET data = '${data}' WHERE lemma = 'talo'`)
      expect((await start(db, at(1))).current).toMatchObject({ picture: null })
    }
  })
})
