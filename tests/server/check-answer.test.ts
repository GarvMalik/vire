import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb, studyDb } from '~/server/db.server'
import * as study from '~/server/study-handlers.server'

const dir = mkdtempSync(join(tmpdir(), 'vire-check-'))
const before = process.env.VIRE_DATA_DIR
beforeAll(() => {
  process.env.VIRE_DATA_DIR = dir
})
afterAll(async () => {
  await closeDb()
  process.env.VIRE_DATA_DIR = before
  rmSync(dir, { recursive: true, force: true })
})

describe('REQ-010 the checkAnswer server function', () => {
  it('REQ-010 uses the analyser for an unlisted form', async () => {
    const db = await studyDb()
    if (!db.ok) throw new Error(db.error.message)
    // The starter card that asks for tavata, first person present.
    const [card] = await db.data.orm.all<{ id: string }>(sql`SELECT id FROM cards WHERE mode = 'typed' AND json_extract(answer, '$.lemma') = 'tavata'`)
    const check = async (text: string) => {
      const result = await study.checkAnswer({ data: { cardId: card?.id, text } })
      if (!result.ok) throw new Error(result.error.message)
      return result.data
    }
    expect((await check('tapaan')).verdict).toBe('match')
    expect((await check('tapaat')).reason).toContain('*tavata*')
  })
})
