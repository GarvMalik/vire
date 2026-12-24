import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as fc from 'fast-check'
import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { columnNames, csvLine, escapeFormula, EXPORTED_TABLES, tableName, unescapeFormula } from '~/db/export.server'
import { parseDelimited, ROW_SCHEMAS } from '~/db/import.server'
import * as library from '~/db/library-service.server'
import { openDatabase, type Db } from '~/db/open.server'
import * as transfer from '~/db/transfer-service.server'
import type { ExportFormat } from '~/lib/shared/transfer'
import { fixture, writeContent, type Fixture } from './content-fixtures'
import { at, cleanUp, grade, MINUTE, openTest, rows, seeded, start, tempDir, undo, unwrap } from './helpers'

// Whole histories are written and fitted here, which is slow beside other test files on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

const extra: Db[] = []
afterEach(async () => {
  for (const db of extra.splice(0)) await db.close()
  await cleanUp()
})

async function withContent(): Promise<Db> {
  const db = await openDatabase({ mode: 'test', dir: tempDir(), now: at(1), contentDir: writeContent(fixture()) })
  extra.push(db)
  return db
}

async function read(db: Db, format: ExportFormat = 'json'): Promise<string> {
  let out = ''
  for await (const part of transfer.exportAs(db, format)) out += part
  return out
}

async function everything(db: Db) {
  const out: Record<string, unknown> = {}
  for (const table of EXPORTED_TABLES) out[tableName(table)] = await rows(db, `SELECT * FROM ${tableName(table)} ORDER BY rowid`)
  // Sorted, because a fresh installation loads its content in an order of its own.
  for (const [name, list] of Object.entries(out))
    if (name !== 'review_logs') out[name] = (list as unknown[]).map((r) => JSON.stringify(r)).sort()
  return out
}

async function importFile(db: Db, text: string, name = 'vire.json', deck: string | null = null, now = at(20)) {
  const input = { name, text, columns: null, track: 'fi' as const }
  const preview = unwrap(await transfer.previewImport(db, input, now))
  const done = unwrap(await transfer.runImport(db, { ...input, deck, token: preview.token }, now))
  return { preview, done }
}

/** Reads a line as a forgiving spreadsheet does: a quote opens only at the start of a cell, and one that never closes is no error. */
function cellsOf(text: string, separator: string): string[] {
  const cells = ['']
  let [inside, fresh] = [false, true]
  const add = (c: string) => cells.push(`${cells.pop() ?? ''}${c}`)
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    const starts = fresh
    fresh = false
    if (inside && c === '"' && text[i + 1] === '"') add(text[++i]!)
    else if (inside && c === '"') inside = false
    else if (inside) add(c)
    else if (starts && c === '"') inside = true
    else if (c === separator || c === '\n' || c === '\r') {
      cells.push('')
      fresh = true
    } else add(c)
  }
  return cells
}
const risky = fc.string({ unit: fc.constantFrom('=', '+', "'", '"', ';', ',', '\t', '\n', 'a', ' ') })

const quoted = (value: string) => `'${value.replace(/'/g, "''")}'`

/** Sessions, reviews, an undone review, a weight set, settings, a remediation, a capture and a set of the user's. */
async function studied(db: Db, odd = 'a "quote", a\ttab,\r\nlines; =1+1 <b>x</b> ä ö 🙂 __proto__'): Promise<void> {
  // A chapter of the user's own has an idea and no sections; a deck of theirs an introduction.
  for (const kind of ['chapter', 'deck'] as const)
    unwrap(await library.createCollection(db, { kind, track: 'fi', title: `Own ${kind}`, cefr: null, text: 'My idea.' }, at(1)))
  await db.orm.run(sql`UPDATE collections SET started_at = 1`)
  let view = await start(db, at(2))
  view = await grade(db, view, 1, at(2))
  view = await grade(db, view, 3, at(2) + MINUTE)
  view = unwrap(await undo(db, view, at(2) + 2 * MINUTE))
  await grade(db, view, 4, at(2) + 3 * MINUTE)
  const [log] = await rows<{ id: string }>(db, 'SELECT id FROM review_logs LIMIT 1')
  const run = (query: string) => db.orm.run(sql.raw(query))
  const weights = JSON.stringify(Array.from({ length: 34 }, (_, i) => i / 100 + 0.1))
  await run(`INSERT INTO weight_sets VALUES ('${randomUUID()}', 'FSRS-7', '${weights}', '{"logLoss":0.5,"rmse":0.1}', NULL, 0, 5)`)
  await db.orm.run(sql`INSERT INTO remediations VALUES (${randomUUID()}, ${log!.id}, 'gap', 'case', ${odd}, 0, 0)`)
  await db.orm.run(sql`INSERT INTO captures VALUES (${randomUUID()}, ${odd}, NULL, 'fi-word', 'pending', ${JSON.stringify({ track: 'fi', lemmas: [], status: 'recognised', message: null, suggestions: [], title: odd, noteIds: [] })}, 7)`)
  await run(`INSERT OR REPLACE INTO settings VALUES ('app', '{"desiredRetention":0.85,"maximumIntervalDays":365,"newPerDay":{"fi":3,"en":1},"singleKeyShortcuts":true,"regionalNotes":true,"theme":"dark"}')`)
  const set = randomUUID()
  const [first] = await rows<{ id: string }>(db, 'SELECT id FROM notes ORDER BY rowid LIMIT 1')
  await run(`INSERT INTO confusion_sets VALUES ('${set}', ${quoted('Mine')}, NULL)`)
  await run(`INSERT INTO confusion_members VALUES ('${set}', NULL, '${first!.id}')`)
}

describe('export and import', () => {
  it('REQ-014 has a check for every column of every exported table', async () => {
    const db = await openTest()
    for (const table of EXPORTED_TABLES) {
      const name = tableName(table) as keyof typeof ROW_SCHEMAS
      const real = (await rows<{ name: string }>(db, `PRAGMA table_info(${name})`)).map((c) => c.name).sort()
      const schema = ROW_SCHEMAS[name] as unknown as { shape: object }
      expect(Object.keys(schema.shape).sort(), name).toEqual(real)
      expect(columnNames(table).sort(), name).toEqual(real)
    }
    const every = await rows<{ name: string }>(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'search%' AND name NOT LIKE 'sqlite%' AND name NOT LIKE '\\_\\_%' ESCAPE '\\'")
    expect(every.map((r) => r.name).sort()).toEqual([...EXPORTED_TABLES.map(tableName), 'audio_assets', 'import_batches'].sort())
  })

  it('REQ-014 gives back identical rows in an empty database, whatever the text', async () => {
    const text = fc
      .array(fc.oneof(fc.string({ unit: 'binary', maxLength: 8 }), fc.constantFrom('"', "'", ',', '\t', '\r\n', '\\', '=', '<script>', '{', '__proto__')), { maxLength: 8 })
      .map((parts) => parts.join(''))
      .filter((s) => s.isWellFormed() && !s.includes('\0'))
    await fc.assert(
      fc.asyncProperty(text, async (odd) => {
        const source = await seeded()
        await studied(source, odd)
        const file = await read(source)
        const target = await openTest()
        const { done } = await importFile(target, file)
        expect(done.problems).toEqual([])
        expect(done.skip).toBe(0)
        expect(await everything(target)).toEqual(await everything(source))
        expect(await read(target)).toBe(file)
        const own = await rows<{ body: string }>(target, "SELECT body FROM collections WHERE title = 'Own chapter'")
        expect(JSON.parse(own[0]!.body)).toEqual({ idea: 'My idea.', sections: [], confusedWith: [] })
        await cleanUp()
      }),
      { numRuns: 8 },
    )
  }, 60_000)

  it('REQ-014 gives a new installation, with its own supplied content, the same rows and history', async () => {
    const source = await withContent()
    await studied(source)
    const file = await read(source)
    const target = await withContent()
    const { done } = await importFile(target, file)
    expect(done.problems).toEqual([])
    expect(done.add.reviews).toBe(3)
    expect(await everything(target)).toEqual(await everything(source))
  })

  it('R7.2.4 a file cannot say that a person has read an item, unless the course here says the same', async () => {
    const read1 = (f: Fixture) => void (f.chapters[0]!.notes[0]!.detail.readBy = 'person')
    const withRead = async (change: (f: Fixture) => void) => {
      const f = fixture()
      change(f)
      const db = await openDatabase({ mode: 'test', dir: tempDir(), now: at(1), contentDir: writeContent(f) })
      extra.push(db)
      return db
    }
    const claims = async (db: Db) => rows<{ lemma: string; review_status: string }>(db, "SELECT lemma, review_status FROM notes WHERE json_extract(data, '$.detail.readBy') IS NOT NULL")
    const file = await read(await withRead(read1))
    expect(file).toContain('readBy')
    // The same course: the claim is its own.
    const same = await withRead(read1)
    await importFile(same, file)
    expect(await claims(same)).toHaveLength(1)
    // Another course, where nobody has read it.
    const other = await withContent()
    await importFile(other, file)
    expect(await claims(other)).toEqual([])
    const [row] = await rows<{ review_status: string }>(other, `SELECT review_status FROM notes WHERE lemma = '${fixture().chapters[0]!.notes[0]!.lemma}'`)
    expect(row?.review_status).toBe('needs-review')
  })

  it('REQ-014 only adds, and takes history only with its card', async () => {
    const source = await withContent()
    await studied(source)
    const file = await read(source)
    // Into the database it came from: nothing is new.
    const before = await everything(source)
    const again = await importFile(source, file)
    expect(again.done.add).toEqual({ notes: 0, cards: 0, reviews: 0, collections: 0 })
    expect(await everything(source)).toEqual(before)

    // Into another installation that has work of its own: supplied items are there already.
    const other = await withContent()
    await other.orm.run(sql`UPDATE collections SET started_at = 1`)
    await grade(other, await start(other, at(3)), 3, at(3))
    const texts = await rows(other, 'SELECT id, prompt, answer FROM cards ORDER BY id')
    const reviewed = await rows(other, 'SELECT * FROM cards WHERE reps > 0')
    const logs = await rows(other, 'SELECT * FROM review_logs')
    const { done } = await importFile(other, file)
    expect(done.add.cards).toBe(0)
    expect(done.skip).toBeGreaterThan(0)
    // No text changes, and the card with a history of its own stays as it was.
    expect(await rows(other, 'SELECT id, prompt, answer FROM cards ORDER BY id')).toEqual(texts)
    const id = String(reviewed[0]?.id)
    expect(await rows(other, `SELECT * FROM cards WHERE id = '${id}'`)).toEqual(reviewed)
    expect(await rows(other, `SELECT * FROM review_logs WHERE card_id = '${id}'`)).toEqual(logs)
    expect((await rows<{ active: number }>(other, 'SELECT active FROM weight_sets'))[0]?.active).toBe(0)
  })

  it('REQ-014 reports rows it cannot read and imports the rest', async () => {
    const source = await seeded()
    await studied(source)
    const file = JSON.parse(await read(source)) as { tables: Record<string, Record<string, unknown>[]> }
    const card = file.tables.cards![0]!
    file.tables.cards![0] = { ...card, state: 'two' }
    file.tables.notes![1] = { ...file.tables.notes![1]!, evil: 1 }
    const target = await openTest()
    const { done } = await importFile(target, JSON.stringify(file))
    expect(done.problems.length).toBeGreaterThan(1)
    expect((await rows<{ n: number }>(target, `SELECT count(*) AS n FROM review_logs WHERE card_id = '${String(card.id)}'`))[0]?.n).toBe(0)
    expect(done.add.notes).toBe(file.tables.notes!.length - 1)
  })

  it('REQ-014 treats the file as hostile', async () => {
    const db = await openTest()
    const refuse = async (text: string, name = 'x.json') => {
      const result = await transfer.previewImport(db, { name, text, columns: null, track: 'fi' }, at(2))
      expect(result.ok ? result.data : result.error.code).toBe('invalid')
    }
    await refuse('{')
    await refuse('{"format":"vire","version":2,"tables":{}}')
    await refuse('{"format":"vire","version":1,"tables":{},"__proto__":{"a":1}}')
    await refuse(`{"a":${'['.repeat(100_000)}`)
    await refuse(`{"format":"vire","version":1,"tables":{"notes":[${'{},'.repeat(2_000_001)}{}]}}`)
    await refuse('front,back\n"never closed,x', 'x.csv')
    await refuse('a,b\n'.repeat(100_002), 'x.csv')
    const source = await seeded()
    const file = (await read(source)).replace(/"lemma":"/, '"__proto__":{"x":1},"lemma":"')
    const preview = unwrap(await transfer.previewImport(db, { name: 'x.json', text: file, columns: null, track: 'fi' }, at(2)))
    expect(preview.problems[0]?.message).toContain('notes, row 1')
    expect(({} as Record<string, unknown>).x).toBeUndefined()
  }, 30_000)

  it('REQ-014 writes nothing if the import fails half way, and refuses a stale preview', async () => {
    const source = await seeded()
    await studied(source)
    const file = await read(source)
    const target = await openTest()
    const input = { name: 'v.json', text: file, columns: null, track: 'fi' as const }
    const preview = unwrap(await transfer.previewImport(target, input, at(3)))
    await target.orm.run(sql`CREATE TRIGGER die BEFORE INSERT ON review_logs BEGIN SELECT RAISE(ABORT, 'killed'); END`)
    expect((await transfer.runImport(target, { ...input, deck: null, token: preview.token }, at(3))).ok).toBe(false)
    expect((await rows<{ n: number }>(target, 'SELECT count(*) AS n FROM notes'))[0]?.n).toBe(0)
    expect((await transfer.runImport(target, { ...input, deck: null, token: 'old' }, at(3))).ok).toBe(false)
  })

  it('REQ-014 gives CSV text back, with formulas escaped', async () => {
    await fc.assert(
      fc.property(fc.array(fc.string({ unit: 'binary' }), { minLength: 2, maxLength: 4 }), (cells) => {
        const read = parseDelimited(csvLine(cells), ',')[0]?.cells.map(unescapeFormula)
        expect(read).toEqual(cells)
      }),
      { numRuns: 500 },
    )
    await fc.assert(
      fc.property(risky, risky, (text, next) => {
        const safe = escapeFormula(text)
        expect(unescapeFormula(safe)).toBe(text)
        for (const separator of [';', '\t']) expect(cellsOf(csvLine(['house', text, next]), separator).filter((c) => /^[=+\-@]/.test(c))).toEqual([])
      }),
      { numRuns: 2000 },
    )
    for (const start of ['=', '+', '-', '@', '\t', '\r']) expect(escapeFormula(`${start}x`)).toBe(`'${start}x`)

    const source = await openTest()
    const odd = [['=HYPERLINK("x")', '+1'], ["'=already", '-lla/-llä'], ['a, "b"; c', '@ home'], ['two\nlines', 'a<b and c>d'], ["'tis", 'pöydällä']]
    const csv = 'front,back\r\n' + odd.map((cells) => csvLine(cells)).join('')
    const first = await importFile(source, csv, 'My list.csv')
    expect(first.done.add).toEqual({ notes: 5, cards: 5, reviews: 0, collections: 1 })
    expect(first.done.sample.map((s) => [s.front, s.back])).toEqual(odd)
    const out = await read(source, 'csv')
    expect(out).toContain(`"'=HYPERLINK(""x"")"`)

    const target = await openTest()
    await importFile(target, out, 'back.csv', 'Again')
    const texts = (db: Db) => rows(db, "SELECT json_extract(prompt, '$.text') AS f, json_extract(answer, '$.display') AS b FROM cards ORDER BY f, b")
    expect(await texts(target)).toEqual(await texts(source))
    // Importing it twice adds nothing.
    expect((await importFile(target, out, 'back.csv', 'Again')).done).toMatchObject({ skip: 5, add: { notes: 0, collections: 0 } })
    const [card] = await rows<{ mode: string; source: string }>(target, 'SELECT c.mode, n.source FROM cards c JOIN notes n ON n.id = c.note_id LIMIT 1')
    expect(card).toEqual({ mode: 'flip', source: 'Imported from back.csv' })
  })

  it('REQ-014 an import into a used app leaves its settings, and refuses an open capture it could not show', async () => {
    const source = await openTest()
    await importFile(source, 'front,back\nhirvi,moose\n', 'a.csv')
    await source.orm.run(sql`INSERT OR REPLACE INTO settings VALUES ('app', '{"desiredRetention":0.75,"maximumIntervalDays":3650,"newPerDay":{"fi":0,"en":0},"singleKeyShortcuts":true,"regionalNotes":true,"theme":"dark"}')`)
    const file = await read(source, 'json')

    const used = await openTest()
    await importFile(used, 'front,back\nkarhu,bear\n', 'b.csv')
    expect((await importFile(used, file, 'v.json')).done).toMatchObject({ fresh: false, add: { cards: 1 } })
    expect(await rows(used, "SELECT value FROM settings WHERE key = 'app'")).toEqual([])
    expect((await importFile(await openTest(), file, 'v.json')).done.fresh).toBe(true)

    const bad = JSON.parse(file) as { tables: { captures: unknown[] } }
    bad.tables.captures.push({ id: '0190a000-0000-7000-8000-000000000001', raw: 'x', link: null, kind: null, status: 'ready', draft: null, created_at: 1 })
    const preview = await transfer.previewImport(used, { name: 'v.json', text: JSON.stringify(bad), columns: null, track: 'fi' }, at(3))
    expect(JSON.stringify(preview)).toContain('is an open capture without its draft')
  })

  it('REQ-014 leaves out a first row that names the columns, when it is known or when the user says so', async () => {
    const db = await openTest()
    const look = async (text: string, columns: { front: number; back: number; header: boolean } | null) =>
      unwrap(await transfer.previewImport(db, { name: 'a.csv', text, columns, track: 'fi' }, at(2)))
    const unknown = 'finnish;english\nhirvi;moose\n'
    expect(await look(unknown, null)).toMatchObject({ add: { cards: 2 }, chosen: { header: false }, columns: ['Column 1', 'Column 2'] })
    expect(await look(unknown, { front: 0, back: 1, header: true })).toMatchObject({ add: { cards: 1 }, columns: ['finnish', 'english'], sample: [{ front: 'hirvi', back: 'moose' }] })
    const known = 'front,back\nhirvi,moose\n'
    expect(await look(known, null)).toMatchObject({ add: { cards: 1 }, chosen: { header: true } })
    expect(await look(known, { front: 0, back: 1, header: false })).toMatchObject({ add: { cards: 2 } })
  })

  it('REQ-014 a file made for Vire brings level, note and examples, and says what it could not use', async () => {
    const db = await openTest()
    const text = [
      'word;meaning;level;note;example;spoken example;example meaning',
      '# kissa;cat;;;;;',
      ';;;;;;',
      'viitsiä;to be bothered to;b1;Mostly in *negatives*.;En viitsinyt lähteä ulos.;Mä en viittiny lähtee ulos.;I couldn’t be bothered to go out.',
      'talo;house;A1.2;;;;',
      'koira;dog;easy;;;Koira tuli.;',
      `maa;land;;${'x'.repeat(901)};;;`,
      'p\uFFFDyt\uFFFD;table;;;;;',
      ';cat;;;;;',
    ].join('\r\n')
    const { preview, done } = await importFile(db, text, 'words.csv')
    expect(preview).toMatchObject({ add: { notes: 4, cards: 4 }, extras: ['level', 'note', 'example', 'spoken example', 'example meaning'] })
    expect(done.problems.map((p) => [p.line, p.message.split(/[,.]/)[0]])).toEqual([
      [6, 'Added without a level'],
      [6, 'Added without its spoken example or example meaning'],
      [7, 'Added without its note'],
      [8, 'Letters such as ä were damaged when the file was saved'],
      [9, 'The front or the back is empty'],
    ])
    const saved = await rows<{ lemma: string; cefr: string | null; data: string; prompt: string; answer: string }>(db, 'SELECT n.lemma, n.cefr, n.data, c.prompt, c.answer FROM notes n JOIN cards c ON c.note_id = n.id ORDER BY n.id')
    expect(saved.map((r) => [r.lemma, r.cefr])).toEqual([['viitsiä', 'B1.1'], ['talo', 'A1.2'], ['koira', null], ['maa', null]])
    const example = { standard: 'En viitsinyt lähteä ulos.', spoken: 'Mä en viittiny lähtee ulos.', regional: null, gloss: 'I couldn’t be bothered to go out.' }
    expect(JSON.parse(saved[0]!.answer)).toMatchObject({ lang: 'en', display: 'to be bothered to', note: { text: 'Mostly in *negatives*.' }, examples: [example] })
    expect(JSON.parse(saved[0]!.data)).toMatchObject({ gloss: 'to be bothered to', detail: { nuance: 'Mostly in *negatives*.', examples: [example] } })
    // Search and the level filter see them like any other item.
    const find = async (query: string, level: 'B1' | null) =>
      unwrap(await library.listNotes(db, { track: 'fi', collectionId: null, query, offset: 0, level, progress: null, order: 'usual' }, at(20))).hits.map((h) => h.lemma)
    expect(await find('viittiny', null)).toEqual(['viitsiä'])
    expect(await find('', 'B1')).toEqual(['viitsiä'])
    // Swapped by hand: asked the other way round, with everything else as before.
    const other = await openTest()
    const swap = { name: 'words.csv', text, columns: { front: 1, back: 0, header: true }, track: 'fi' as const }
    const look = unwrap(await transfer.previewImport(other, swap, at(20)))
    expect(look).toMatchObject({ add: { notes: 4 }, marked: 1 })
    expect(look.sample[0]).toEqual({ front: 'to be bothered to', back: 'viitsiä' })
    unwrap(await transfer.runImport(other, { ...swap, deck: null, token: look.token }, at(20)))
    const [turned] = await rows<{ lemma: string; cefr: string; data: string; prompt: string; answer: string }>(other, 'SELECT n.lemma, n.cefr, n.data, c.prompt, c.answer FROM notes n JOIN cards c ON c.note_id = n.id ORDER BY n.id LIMIT 1')
    expect(turned).toMatchObject({ lemma: 'viitsiä', cefr: 'B1.1' })
    expect(JSON.parse(turned!.data)).toMatchObject({ gloss: 'to be bothered to' })
    expect(JSON.parse(turned!.prompt)).toMatchObject({ lang: 'en', text: 'to be bothered to' })
    expect(JSON.parse(turned!.answer)).toMatchObject({ lang: 'fi', display: 'viitsiä', examples: [example] })
    // A tab-separated copy called .txt, with a number in front of each word.
    const numbered = '#\tword\tmeaning\tnote\n1\ttalo\thouse\tk\uFFFDyt\uFFFD\n#\t# koira\tdog\t\n'
    expect(unwrap(await transfer.previewImport(await openTest(), { name: 'a.txt', text: numbered, columns: null, track: 'fi' }, at(2)))).toMatchObject({
      kind: 'csv', add: { notes: 1 }, marked: 1, sample: [{ front: 'talo', back: 'house' }], problems: [{ line: 2 }],
    })
    const english = 'word,meaning,example,spoken example\nimply,to suggest,She implied it.,x\n'
    expect(unwrap(await transfer.previewImport(await openTest(), { name: 'a.csv', text: english, columns: null, track: 'en' }, at(2))).problems).toEqual([{ line: 2, message: 'Added without its spoken example, which only Finnish has.' }])
    // It leaves again whole, and any other file is read as before.
    expect((await importFile(await openTest(), await read(db), 'v.json')).done.add.cards).toBe(4)
    expect((await importFile(await openTest(), 'front,back,level\nkarhu,bear,hard\n', 'other.csv')).done).toMatchObject({ extras: [], problems: [], add: { cards: 1 } })
  })

  it('REQ-014 reads CSV with semicolons or tabs and a byte order mark', async () => {
    const db = await openTest()
    for (const [name, text] of [['a.csv', '\uFEFFtalo;house\nkissa;cat'], ['b.csv', 'koira\tdog\n\nmaa\tland\n']] as const) {
      const { done } = await importFile(db, text, name)
      expect(done.add.cards).toBe(2)
    }
  })

  it('REQ-014 reads Anki text, strips HTML and says that cloze is left out', async () => {
    const db = await openTest()
    const text = '#separator:tab\n#html:true\n#tags column:3\ntalo\t<div>a <b>house</b>&nbsp;&amp; home</div>\tx\n"two\nlines"\t<script>alert(1)</script>two\t\n{{c1::kissa}}\tcat\tx\n'
    const { done } = await importFile(db, text, 'deck.txt')
    expect(done.sample).toEqual([
      { front: 'talo', back: 'a house & home' },
      { front: 'two\nlines', back: 'two' },
    ])
    expect(done.problems).toEqual([{ line: 7, message: 'Anki cloze notes are not imported.' }])

    const source = await seeded()
    const anki = await read(source, 'anki')
    expect(anki.startsWith('#separator:tab\n#html:false\n#guid column:1\n')).toBe(true)
    const into = await openTest()
    const round = await importFile(into, anki, 'vire.txt')
    expect(round.done.add.cards).toBeGreaterThan(0)
    expect(round.done.chosen).toEqual({ front: 1, back: 2, header: false })
  })

  it('REQ-034 the Anki file gives what was said before the open turn of a conversation', async () => {
    const f = fixture()
    const say = (standard: string) => ({ standard, spoken: null, regional: null, gloss: 'x' })
    f.chapters[0]!.notes[0]!.cards[0]!.prompt.turns = [{ ...say('Hei! Mitä saisi olla?'), who: 'they' }]
    const db = await openDatabase({ mode: 'test', dir: tempDir(), now: at(1), contentDir: writeContent(f) })
    extra.push(db)
    expect(await read(db, 'anki')).toContain(`[They: Hei! Mitä saisi olla?] ${f.chapters[0]!.notes[0]!.cards[0]!.prompt.text}`)
  })

  it('REQ-014 writes chapters and notes as Markdown', async () => {
    const db = await withContent()
    const out = await read(db, 'markdown')
    expect(out).toContain('## Alpha')
    expect(out).toContain('- **talo**: gloss of talo')
    unwrap(await library.createCollection(db, { kind: 'chapter', track: 'fi', title: 'Mine', cefr: null, text: 'My own idea. ![x](http://example.org/x.png) \\<img>' }, at(2)))
    // An image would be fetched by whatever shows the file.
    expect(await read(db, 'markdown')).toContain('## Mine\n\nMy own idea. !\\[x](http://example.org/x.png) \\\\\\<img>')
  })

  it('REQ-019 exports no file paths', async () => {
    const db = await withContent()
    const path = join(tempDir(), 'secret.json')
    writeFileSync(path, 'x')
    await db.orm.run(sql`UPDATE settings SET value = json_set(value, '$.broken', json_array(${path})) WHERE key = 'content'`)
    expect(await read(db)).not.toContain('secret.json')
  })
})

describe('backups', () => {
  it('REQ-020 makes, lists and previews copies, and takes no path from outside', async () => {
    const db = await seeded()
    await grade(db, await start(db, at(2)), 3, at(2))
    const list = unwrap(await transfer.makeBackup(db, null, at(2)))
    const manual = list.find((b) => b.name.endsWith('-manual.db'))
    expect(manual).toMatchObject({ kind: 'change', reviews: 1 })
    expect(unwrap(await transfer.listBackups(db, null, at(2))).map((b) => b.kind)).toContain('daily')
    await grade(db, await start(db, at(2) + MINUTE), 3, at(2) + MINUTE)
    expect(unwrap(await transfer.previewRestore(db, { name: manual!.name }, at(2))).newer).toBe(1)
    expect((await transfer.previewRestore(db, { name: `../${randomUUID()}` }, at(2))).ok).toBe(false)
    expect((await transfer.previewRestore(db, { name: join(db.dir, 'vire.db') }, at(2))).ok).toBe(false)
  })

  it('REQ-6106 B6 marks CSV/Anki imported notes as needs-review rather than reviewed', async () => {
    const db = await openTest()
    await importFile(db, 'front,back\ntalo,house\n', 'words.csv', 'Imported deck')
    const [note] = await rows<{ review_status: string }>(db, "SELECT review_status FROM notes WHERE lemma = 'talo'")
    expect(note?.review_status).toBe('needs-review')
  })

  it('REQ-6106 B3 undoes an import batch without losing reviews made afterwards on other cards', async () => {
    const db = await seeded()
    const imported = await importFile(db, 'front,back\nkissa,cat\nkoira,dog\n', 'animals.csv', 'Animals')
    expect(imported.done.batchId).toBeTruthy()
    // Review an existing seeded card AFTER the import.
    await grade(db, await start(db, at(2)), 3, at(2))
    const batches = unwrap(await transfer.listImportBatches(db, null, at(2)))
    expect(batches).toHaveLength(1)
    expect(batches[0]?.id).toBe(imported.done.batchId)
    const undone = unwrap(await transfer.undoImport(db, { id: imported.done.batchId! }, at(3)))
    expect(undone).toEqual({ notesRemoved: 2, cardsRemoved: 2 })
    // Imported notes are soft-deleted and hidden from FTS5, while the later review is 100% preserved.
    const active = await rows<{ n: number }>(db, "SELECT count(*) AS n FROM notes WHERE lemma IN ('kissa', 'koira') AND deleted_at IS NULL")
    expect(active[0]?.n).toBe(0)
    const reviews = await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs WHERE rolled_back_at IS NULL')
    expect(reviews[0]?.n).toBe(1)
    expect(unwrap(await transfer.listImportBatches(db, null, at(3)))).toHaveLength(0)
  })

  it('REQ-6106 B3 undoing a full import into a fresh installation keeps the course, and importing again brings the rest back', async () => {
    const source = await withContent()
    await importFile(source, 'front,back\nkissa,cat\nkoira,dog\n', 'animals.csv', 'Animals', at(1))
    const alpha = unwrap(await library.listCollections(source, null, at(1))).find((c) => c.title === 'Alpha')!
    unwrap(await library.startCollection(source, { id: alpha.id, started: true }, at(1)))
    await grade(source, await start(source, at(2)), 3, at(2))
    const file = await read(source)

    const db = await withContent()
    const live = async () => (await rows<{ notes: number; cards: number }>(db, 'SELECT (SELECT count(*) FROM notes WHERE deleted_at IS NULL) AS notes, (SELECT count(*) FROM cards WHERE deleted_at IS NULL) AS cards'))[0]!
    const course = await live()
    const first = await importFile(db, file)
    expect(first.preview.fresh).toBe(true)
    expect(unwrap(await transfer.listImportBatches(db, null, at(20)))).toMatchObject([{ notes: 2, cards: 2 }])
    const full = await live()

    expect(unwrap(await transfer.undoImport(db, { id: first.done.batchId! }, at(21)))).toEqual({ notesRemoved: 2, cardsRemoved: 2 })
    expect(await live()).toEqual(course)
    expect((await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]?.n).toBe(1)

    const second = await importFile(db, file, 'vire.json', null, at(22))
    expect(second.preview.add).toMatchObject({ notes: 2, cards: 2, reviews: 0 })
    expect(await live()).toEqual(full)
    // The second import can be undone like the first.
    expect(unwrap(await transfer.undoImport(db, { id: second.done.batchId! }, at(23)))).toEqual({ notesRemoved: 2, cardsRemoved: 2 })
    expect(await live()).toEqual(course)
  })

  it('REQ-6106 B3 importing again leaves deleted what the user deleted', async () => {
    const source = await withContent()
    await importFile(source, 'front,back\nkissa,cat\nkoira,dog\n', 'animals.csv', 'Animals', at(1))
    const file = await read(source)
    const db = await withContent()
    const { done } = await importFile(db, file)
    const cat = (await rows<{ id: string }>(db, "SELECT id FROM notes WHERE lemma = 'kissa'"))[0]!
    unwrap(await library.deleteNote(db, { id: cat.id }, at(21)))
    unwrap(await transfer.undoImport(db, { id: done.batchId! }, at(22)))
    await importFile(db, file, 'vire.json', null, at(23))
    expect(await rows(db, "SELECT lemma FROM notes WHERE lemma IN ('kissa', 'koira') AND deleted_at IS NULL")).toEqual([{ lemma: 'koira' }])
  })
})
