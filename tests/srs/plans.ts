/**
 * The shape of the three card queries. libsql is synchronous, so a test timeout cannot stop a query
 * that SQLite has planned badly. EXPLAIN QUERY PLAN runs nothing and fails at once instead.
 */
import { sql, type SQL } from 'drizzle-orm'
import { expect } from 'vitest'
import type { Db } from '~/db/open.server'
import { learningCardsQuery, lightCardsQuery, liveQueueQuery } from '~/db/repo.server'
import { at } from './helpers'

const plan = async (db: Db, query: SQL) => (await db.orm.all<{ detail: string }>(sql`EXPLAIN QUERY PLAN ${query}`)).map((r) => r.detail)
/** The loops of the outer query, in the order they nest. */
const loops = (steps: string[]) => steps.filter((s) => /^(SCAN|SEARCH|MULTI-INDEX)/.test(s))
const byId = (table: string) => expect.stringMatching(new RegExp(`^SEARCH ${table} USING .*\\(id=\\?\\)`)) as string

export async function expectGoodPlans(db: Db): Promise<void> {
  const due = { now: at(20), day: '2026-12-20' }
  for (const query of [lightCardsQuery(), lightCardsQuery(due)]) {
    // After the chapter list is built: one pass over the cards, then look-ups only.
    expect(loops(await plan(db, query)).slice(-3)).toEqual(['SCAN c', byId('n'), expect.stringContaining('SEARCH main USING AUTOMATIC')])
  }
  // The last two are inside the look-up of a new card's started chapters: its memberships, then each chapter.
  expect(loops(await plan(db, liveQueueQuery(['a', 'b'], due.now, due.day)))).toEqual([
    expect.stringMatching(/^SCAN q /),
    byId('c'),
    byId('n'),
    expect.stringMatching(/^SEARCH cn USING .*\(note_id=\?\)/),
    byId('col'),
  ])
  expect(loops(await plan(db, learningCardsQuery(due.now)))).toEqual([expect.stringMatching(/^SEARCH c USING INDEX cards_state_due /), byId('n')])
}
