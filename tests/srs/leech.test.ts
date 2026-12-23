/** REQ-008: flagging, the four reformulations, suspending, and the card that cannot be played. */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { syncContent } from '~/db/content.server'
import * as leech from '~/db/leech-service.server'
import type { Db } from '~/db/open.server'
import * as service from '~/db/study-service.server'
import type { Reformulation } from '~/lib/shared/remediation'
import type { SessionView } from '~/lib/shared/study'
import { card, writeContent } from './content-fixtures'
import { at, cardRow, cleanUp, gradeInput, grade, rows, start, undo, unwrap } from './helpers'
import { finish, studying, today } from './phase4-helpers'

afterAll(cleanUp)

/** A card in review with 4 misses, then missed again. */
async function flagged() {
  const made = await studying()
  const { db } = made
  const opening = await start(db, at(1))
  const id = opening.current!.id
  await grade(db, opening, 4, at(1))
  await rows(db, `UPDATE cards SET misses = 4, due_at = ${at(28)} WHERE id = '${id}'`)
  await rows(db, `UPDATE cards SET suspended_at = 1 WHERE state = 0 AND note_id <> (SELECT note_id FROM cards WHERE id = '${id}')`)
  let view = await start(db, at(28))
  expect(view.current?.id).toBe(id)
  const input = { ...gradeInput(view, view.current!, 1), answerText: 'vaara' }
  view = unwrap(await service.gradeCard(db, input, at(28)))
  return { ...made, id, view }
}

const version = async (db: Db, id: string) => (await rows<{ version: number }>(db, `SELECT version FROM cards WHERE id = '${id}'`))[0]!.version
const change = async (db: Db, id: string, value: Reformulation, now = at(28, 11)) =>
  unwrap(await leech.reformulate(db, { cardId: id, version: await version(db, id), change: value }, now))
const list = async (db: Db) => unwrap(await leech.listLeeches(db, null, at(28)))

describe('leeches', () => {
  it('REQ-008 the fifth miss flags the card, and Today and the list show it with its wrong answers', async () => {
    const { db, id } = await flagged()
    expect((await today(db, 28, 12)).leeches).toBe(1)
    const [found] = await list(db)
    expect(found).toMatchObject({ cardId: id, misses: 5, wrongAnswers: ['vaara'], track: 'fi', collection: 'Alpha' })
    expect(found!.s90).toBeLessThan(21)
    unwrap(await leech.setSuspended(db, { cardId: id, suspended: true }, at(28)))
    expect([await list(db), (await today(db, 28, 12)).leeches]).toEqual([[], 0])
    unwrap(await leech.setSuspended(db, { cardId: id, suspended: false }, at(28)))
    expect((await list(db)).length).toBe(1)
  })

  it('REQ-008 a suspended card is listed and comes back with the schedule it had', async () => {
    const { db, id } = await flagged()
    const kept = async () => (({ due_at, state, stability, reps, lapses }) => ({ due_at, state, stability, reps, lapses }))(await cardRow(db, id))
    const before = await kept()
    await rows(db, 'UPDATE cards SET suspended_at = NULL')
    expect(unwrap(await leech.listSuspended(db, null, at(28)))).toEqual({ cards: [], total: 0 })
    await change(db, id, { kind: 'suspend' })
    const found = unwrap(await leech.listSuspended(db, null, at(28)))
    expect(found).toMatchObject({ total: 1, cards: [{ cardId: id, track: 'fi' }] })
    unwrap(await leech.setSuspended(db, { cardId: id, suspended: false }, at(29)))
    expect(unwrap(await leech.listSuspended(db, null, at(29))).total).toBe(0)
    expect(await kept()).toEqual(before)
  })

  it('REQ-008 a card that left the course is not listed and cannot be brought back', async () => {
    const { db, id } = await flagged()
    await rows(db, `UPDATE cards SET suspended_at = CASE WHEN id = '${id}' THEN 5 END, withdrawn_at = CASE WHEN id = '${id}' THEN 5 END`)
    expect(unwrap(await leech.listSuspended(db, null, at(28))).total).toBe(0)
    expect((await leech.setSuspended(db, { cardId: id, suspended: false }, at(28))).ok).toBe(false)
    expect((await cardRow(db, id)).suspended_at).toBe(5)
  })

  it('REQ-008 a split suspends the card, adds siblings at the end, resets the count and survives a content update', async () => {
    const { db, id, view, folder, content } = await flagged()
    const noteId = (await cardRow(db, id)).note_id as string
    const simpler = [card('typed', 'one ___', 'a'), card('typed', 'two ___', 'b')]
    await change(db, id, { kind: 'split', cards: simpler })
    const old = await cardRow(db, id)
    expect([old.misses, old.leech_at, old.reformulated_at !== null, old.suspended_at !== null]).toEqual([0, null, true, true])
    const places = await rows<{ place: number; state: number }>(db, `SELECT place, state FROM cards WHERE note_id = '${noteId}' ORDER BY place`)
    expect(places.map((c) => c.place)).toEqual([0, 1, 2, 3])
    expect(places.slice(2).map((c) => c.state)).toEqual([0, 0])

    // Siblings: the note was graded today, so none of the new cards may be studied until tomorrow.
    const queue = await start(db, at(28, 12))
    expect(queue.current?.noteId).not.toBe(noteId)

    // Undoing the grade from before the reformulation does not bring the mark back.
    unwrap(await undo(db, view, at(28, 12)))
    expect([(await cardRow(db, id)).misses, (await cardRow(db, id)).leech_at]).toEqual([0, null])

    // The next day one card of the note is offered, and only one.
    await finish(db, await start(db, at(29)), 29)
    const shown = await rows(db, `SELECT DISTINCT l.card_id FROM review_logs l JOIN cards c ON c.id = l.card_id WHERE c.note_id = '${noteId}' AND l.study_day = '2026-12-29'`)
    expect(shown).toHaveLength(1)

    content.chapters[0]!.notes[0]!.cards = [card('flip', 'changed', 'changed')]
    content.chapters[1]!.notes[0]!.cards = [card('flip', 'changed', 'changed')]
    writeContent(content, folder)
    await syncContent(db, at(30), folder)
    const after = await rows<{ suspended_at: number | null; deleted_at: number | null }>(db, `SELECT * FROM cards WHERE note_id = '${noteId}' ORDER BY place`)
    expect(after).toHaveLength(4)
    expect(after.slice(2).map((c) => [c.suspended_at, c.deleted_at])).toEqual([[null, null], [null, null]])
  })

  it('REQ-008 undo of the flagging grade after a reformulation leaves the count at zero', async () => {
    const { db, id, view } = await flagged()
    await change(db, id, { kind: 'example', example: { standard: 'Oma lause.', spoken: null, regional: null, gloss: null } }, at(27))
    unwrap(await undo(db, view, at(28, 1)))
    const row = await cardRow(db, id)
    expect([row.misses, row.leech_at, row.state]).toEqual([0, null, 2])
    expect((JSON.parse(row.answer as string) as { examples: { standard: string }[] }).examples[0]!.standard).toBe('Oma lause.')
  })

  it('REQ-008 a cue keeps the schedule, a reformulated card is flagged after 3 misses, and an old version is refused', async () => {
    const { db, id } = await flagged()
    const before = await cardRow(db, id)
    const next = card('typed', 'with a cue ___', 'x')
    const stale = await leech.reformulate(db, { cardId: id, version: 0, change: { kind: 'suspend' } }, at(28))
    expect(stale.ok ? null : stale.error.code).toBe('stale_card')
    await change(db, id, { kind: 'cue', prompt: next.prompt, answer: next.answer })
    const after = await cardRow(db, id)
    expect([after.stability, after.due_at, after.misses, after.leech_at]).toEqual([before.stability, before.due_at, 0, null])

    await rows(db, `UPDATE cards SET misses = 2, state = 2, schedule_status = 'review', learning_step = 0, due_at = ${at(29)} WHERE id = '${id}'`)
    let view = await start(db, at(29))
    for (let i = 0; view.current && view.current.id !== id && i < 30; i++) view = await grade(db, view, 3, at(29))
    await grade(db, view, 1, at(29))
    expect((await cardRow(db, id)).leech_at).not.toBeNull()
  })
})

describe('a card that cannot be played', () => {
  async function listening() {
    const made = await studying()
    await rows(made.db, `UPDATE cards SET mode = 'listen' WHERE place = 0`)
    const view = await start(made.db, at(1))
    expect(view.current?.mode).toBe('listen')
    return { ...made, view }
  }
  const swap = async (db: Db, view: SessionView, cardId = view.current!.id) =>
    unwrap(await service.swapCard(db, { sessionId: view.sessionId, cardId }, at(1)))

  it('REQ-006 another card of its note takes its place, without a grade', async () => {
    const { db, view } = await listening()
    const after = await swap(db, view)
    expect([after.current!.noteId, after.current!.mode, after.remaining, after.done]).toEqual([view.current!.noteId, 'typed', view.remaining, 0])
    expect(await swap(db, view)).toEqual(after)
    // A new queue of the same day does not take the listening card up again.
    unwrap(await service.endSession(db, { sessionId: view.sessionId }, at(1)))
    const next = await start(db, at(1))
    expect(next.current!.id).toBe(after.current!.id)
  })

  it('REQ-006 with no other card to show, it leaves the session and waits for another day', async () => {
    const { db, view } = await listening()
    const gone = view.current!.id
    await rows(db, `UPDATE cards SET suspended_at = 1 WHERE note_id = '${view.current!.noteId}' AND id <> '${gone}'`)
    const after = await swap(db, view)
    expect([after.remaining, after.done, after.current!.id === gone]).toEqual([view.remaining - 1, 0, false])
    unwrap(await service.endSession(db, { sessionId: view.sessionId }, at(1)))
    expect((await start(db, at(1, 11))).current!.id).not.toBe(gone)
    expect(await rows(db, 'SELECT id FROM review_logs')).toEqual([])
    const tomorrow = await start(db, at(2))
    expect(tomorrow.current!.id).toBe(gone)
    const unknown = await service.swapCard(db, { sessionId: tomorrow.sessionId, cardId: randomUUID() }, at(2))
    expect(unknown.ok).toBe(false)
  })
})
