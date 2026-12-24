import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Chapter } from '~/lib/shared/content'
import { closeDb, studyDb } from '~/server/db.server'
import * as library from '~/server/library-handlers.server'
import { fixture, writeContent } from '../srs/content-fixtures'
import { cleanUp } from '../srs/helpers'

const dir = mkdtempSync(join(tmpdir(), 'vire-exercise-'))
const before = process.env.VIRE_DATA_DIR
const real = (file: string) => JSON.parse(readFileSync(join(process.cwd(), 'src/content/chapters', file), 'utf8')) as Chapter
beforeAll(() => {
  process.env.VIRE_DATA_DIR = dir
  // The two chapters that are asked about, and not the whole course.
  process.env.VIRE_CONTENT_DIR = writeContent({ ...fixture(), chapters: [real('verbs/past.json'), real('object/decision.json')] })
})
afterAll(async () => {
  await closeDb()
  await cleanUp()
  process.env.VIRE_DATA_DIR = before
  rmSync(dir, { recursive: true, force: true })
})

const open = async () => {
  const db = await studyDb()
  if (!db.ok) throw new Error(db.error.message)
  return db.data.orm
}
const chapter = async (key: string) => (await (await open()).all<{ id: string }>(sql`SELECT id FROM collections WHERE content_key = ${key}`))[0]?.id

/** Everything the app keeps, as text. */
async function everything(): Promise<Record<string, string>> {
  const orm = await open()
  const tables = await orm.all<{ name: string }>(sql`SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%'`)
  const out: Record<string, string> = {}
  for (const { name } of tables) out[name] = JSON.stringify(await orm.all(sql.raw(`SELECT * FROM "${name}"`)))
  return out
}

describe('REQ-035 the checkExercise server function', () => {
  it('REQ-035 checks a gap and a built sentence, and changes nothing in the database', async () => {
    const past = await chapter('fi.verbs.past')
    const decision = await chapter('fi.object.decision')
    const kept = await everything()
    expect(Object.keys(kept)).toEqual(expect.arrayContaining(['cards', 'review_logs', 'sessions', 'study_epochs', 'remediations']))

    const gap = (text: string) => library.checkExercise({ data: { chapterId: past, slug: 'lapset-lauloivat', given: { text } } })
    expect(await gap('lauloivat')).toMatchObject({ ok: true, data: { kind: 'gap', check: { verdict: 'match' } } })
    expect(await gap('laulivat')).toMatchObject({ ok: true, data: { check: { verdict: 'mismatch', reason: expect.stringContaining('rule 3') as string } } })

    const build = (form: string, order = [0, 1, 2]) =>
      library.checkExercise({ data: { chapterId: decision, slug: 'loysin-avaimen', given: { pieces: order.map((piece) => ({ piece, form: piece === 1 ? form : null })) } } })
    expect(await build('avaimen')).toMatchObject({ ok: true, data: { kind: 'build', check: { right: true } } })
    expect(await build('avainta')).toMatchObject({ ok: true, data: { check: { right: false, knownOrder: true } } })
    expect(await build('avaimen', [1, 2, 0])).toMatchObject({ ok: true, data: { check: { right: false, knownOrder: false } } })

    expect(await everything()).toEqual(kept)
  })

  it('REQ-035 refuses what is not an answer to that exercise', async () => {
    const id = await chapter('fi.object.decision')
    const send = async (slug: string, given: unknown) => {
      const result = await library.checkExercise({ data: { chapterId: id, slug, given } })
      return result.ok ? null : result.error.code
    }
    expect(await send('nothing', { text: 'x' })).toBe('not_found')
    expect(await send('loysin-avaimen', { text: 'avaimen' })).toBe('invalid')
    expect(await send('suljin-ikkunan', { pieces: [{ piece: 0, form: null }] })).toBe('invalid')
    expect(await send('loysin-avaimen', { pieces: [{ piece: 0, form: null }] })).toBe('invalid')
    expect(await send('../x', { text: 'x' })).toBe('invalid')
  })
})
