/** R7.3.4: which section explains a missed card, the new sentence, and when a drill is offered. */
import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import type { Db } from '~/db/open.server'
import * as service from '~/db/study-service.server'
import type { GapExercise } from '~/lib/shared/practice'
import type { RuleHelp } from '~/lib/shared/remediation'
import { card, fixture } from './content-fixtures'
import { at, cleanUp, gradeInput, rows, start, undo, unwrap } from './helpers'
import { studying } from './phase4-helpers'

afterAll(cleanUp)

const gap = (kind: 'try' | 'more', slug: string): GapExercise => {
  const { prompt, answer } = card('typed', `${slug} ___.`, slug)
  return { kind, slug, prompt, answer }
}

/** The first chapter: four items under its first section, one under its second, one under none. */
async function course() {
  const content = fixture()
  const a = content.chapters[0]!
  const key = (n: number) => a.notes[n]!.key
  const section = { text: 'Text.', examples: [], table: null }
  a.body.sections = [
    { heading: 'Rule one', ...section, items: [0, 1, 2, 3].map(key), exercises: [gap('try', 'first'), gap('more', 'second'), gap('more', 'third')] },
    { heading: 'Rule two', ...section, items: [key(4)] },
  ]
  const { db } = await studying(content)
  const ids = await rows<{ id: string; mode: string; lemma: string }>(
    db,
    `SELECT c.id, c.mode, n.lemma FROM cards c JOIN notes n ON n.id = c.note_id WHERE n.content_key LIKE '${a.key}.%' ORDER BY n.content_key, c.mode`,
  )
  return { db, cards: (mode: 'typed' | 'flip') => ids.filter((c) => c.mode === mode).map((c) => c.id) }
}

/** Shows this card alone, misses it, and says why. */
async function miss(db: Db, id: string, day: number, cause: 'gap' | 'slip' = 'gap') {
  await rows(db, `UPDATE cards SET suspended_at = CASE WHEN id = '${id}' THEN NULL ELSE 1 END, due_at = CASE WHEN id = '${id}' AND state <> 0 THEN ${at(day, 9)} ELSE due_at END`)
  await rows(db, `UPDATE sessions SET ended_at = ${at(day, 9)} WHERE ended_at IS NULL`)
  const view = await start(db, at(day))
  expect(view.current?.id).toBe(id)
  const input = { ...gradeInput(view, view.current!, 1), answerText: 'wrong' }
  unwrap(await service.gradeCard(db, input, at(day, 10, 1)))
  const chosen = unwrap(await service.chooseCause(db, { sessionId: view.sessionId, attemptId: input.attemptId, cause, replacementId: randomUUID() }, at(day, 10, 2)))
  return { ...chosen, undo: async () => unwrap(await undo(db, chosen.session, at(day, 10, 3))) }
}
const slugs = (help: RuleHelp | null) => help && [help.next, ...help.drill].map((p) => p?.exercise.slug)

describe('R7.3.4 help with a rule', () => {
  it('R7.3.4 names the section, and gives another sentence each time and never the card itself', async () => {
    const { db, cards } = await course()
    const [one] = cards('typed') as [string]
    const first = await miss(db, one, 1)
    expect(first.help).toMatchObject({ section: 1, heading: 'Rule one', drill: [], next: { cardId: null, exercise: { slug: 'second' } } })
    expect((await miss(db, one, 2)).help?.next?.exercise.slug).toBe('third')
    expect((await miss(db, one, 3)).help?.next?.exercise.slug).toBe('first')
    expect((await miss(db, one, 4)).help?.next?.exercise.slug).toBe('second')
  })

  it('R7.3.4 has nothing to offer after a slip, for an item that no section explains, or outside a chapter', async () => {
    const { db, cards } = await course()
    const typed = cards('typed')
    expect((await miss(db, typed[0]!, 1, 'slip')).help).toBeNull()
    expect((await miss(db, typed[5]!, 1)).help).toBeNull()
    // Explained, but nothing to practise with: the link alone.
    expect((await miss(db, typed[4]!, 1)).help).toMatchObject({ section: 2, next: null, drill: [] })
  })

  it('R7.3.4 offers the drill at three different cards, not at two, and not at three misses of one', async () => {
    const { db, cards } = await course()
    const [a, b, c] = cards('typed') as [string, string, string]
    for (const day of [1, 2, 3]) expect((await miss(db, a, day)).help?.drill).toEqual([])
    expect((await miss(db, b, 4)).help?.drill).toEqual([])
    const third = await miss(db, c, 5)
    expect(third.help?.drill.length).toBeGreaterThan(0)
    expect(new Set(slugs(third.help)).size).toBe(slugs(third.help)?.length)
  })

  it('R7.3.4 leaves out slips, undone grades, misses older than 14 days and earlier epochs', async () => {
    const { db, cards } = await course()
    const typed = cards('typed')
    const flip = cards('flip')
    await miss(db, typed[0]!, 1)
    await miss(db, typed[1]!, 1)
    // A slip on a typed answer becomes Hard. On a flip card the Again stays, and is marked.
    await miss(db, typed[2]!, 2, 'slip')
    await miss(db, flip[2]!, 3, 'slip')
    await (await miss(db, typed[3]!, 4)).undo()
    expect((await miss(db, typed[1]!, 5)).help?.drill).toEqual([])
    // The third card, but the first two misses are more than 14 days old by then, except the last one.
    expect((await miss(db, typed[3]!, 17)).help?.drill).toEqual([])
    expect((await miss(db, typed[2]!, 17)).help?.drill.length).toBeGreaterThan(0)

    await rows(db, `UPDATE study_epochs SET ended_at = ${at(18)} WHERE ended_at IS NULL`)
    await rows(db, `INSERT INTO study_epochs (started_at, reason, desired_retention) VALUES (${at(18)}, 'memory-reset', 0.9)`)
    expect((await miss(db, typed[0]!, 19)).help?.drill).toEqual([])
  })

  it('R7.3.4 fills a drill up to five with cards that rest, and leaves alone what is due soon', async () => {
    const { db, cards } = await course()
    const [a, b, c, d] = cards('typed') as [string, string, string, string]
    await miss(db, a, 1)
    await miss(db, b, 1)
    await rows(db, `UPDATE cards SET suspended_at = NULL, state = 2, due_at = ${at(60)}`)
    await rows(db, `UPDATE cards SET due_at = ${at(8)} WHERE id = '${b}'`)
    // `miss` puts the others away for a moment, so the question is asked again once they are back.
    const third = await miss(db, c, 5)
    await rows(db, 'UPDATE cards SET suspended_at = NULL')
    const again = unwrap(await service.chooseCause(db, { sessionId: third.session.sessionId, attemptId: third.attemptId, cause: 'gap', replacementId: randomUUID() }, at(5, 10, 3)))
    expect(again.help?.drill.length).toBeLessThanOrEqual(5)
    const taken = [again.help?.next, ...(again.help?.drill ?? [])].map((p) => p?.cardId).filter((id) => id !== null)
    // `a` and `d` rest for weeks. `b` is due in three days, and `c` is the card itself.
    expect(taken.sort()).toEqual([a, d].sort())
  })

  it('R7.3.4 REQ-007 writes nothing but the cause', async () => {
    const { db, cards } = await course()
    const [one] = cards('typed') as [string]
    const missed = await miss(db, one, 1)
    const kept = async () => JSON.stringify([await rows(db, 'SELECT * FROM cards'), await rows(db, 'SELECT * FROM review_logs'), await rows(db, 'SELECT * FROM study_epochs'), await rows(db, 'SELECT * FROM remediations')])
    const before = await kept()
    unwrap(await service.chooseCause(db, { sessionId: missed.session.sessionId, attemptId: missed.attemptId, cause: 'gap', replacementId: randomUUID() }, at(1, 10, 5)))
    expect(await kept()).toBe(before)
  })

  it('R7.3.4 the 14 days end on the millisecond', async () => {
    const { db, cards } = await course()
    const typed = cards('typed')
    await miss(db, typed[0]!, 1)
    await miss(db, typed[1]!, 2)
    const { session } = await miss(db, typed[2]!, 8)
    const [{ id }] = (await rows<{ id: string }>(db, 'SELECT attempt_id AS id FROM review_logs ORDER BY reviewed_at DESC LIMIT 1')) as [{ id: string }]
    const again = async (now: number) => unwrap(await service.chooseCause(db, { sessionId: session.sessionId, attemptId: id, cause: 'gap', replacementId: randomUUID() }, now)).help?.drill.length ?? 0
    const first = at(1, 10, 1)
    expect(await again(first + 14 * 86_400_000)).toBeGreaterThan(0)
    expect(await again(first + 14 * 86_400_000 + 1)).toBe(0)
  })

  it('R7.3.4 REQ-007 reads one card as it is now, and none that is deleted or suspended', async () => {
    const { db, cards } = await course()
    const [one] = cards('typed') as [string]
    const before = await rows(db, 'SELECT * FROM cards ORDER BY id')
    expect(unwrap(await service.getCard(db, { cardId: one }, at(1))).id).toBe(one)
    expect(await rows(db, 'SELECT * FROM cards ORDER BY id')).toEqual(before)
    await rows(db, `UPDATE cards SET suspended_at = 1 WHERE id = '${one}'`)
    expect(await service.getCard(db, { cardId: one }, at(1))).toMatchObject({ ok: false, error: { code: 'not_found' } })
    await rows(db, `UPDATE cards SET suspended_at = NULL, deleted_at = 1 WHERE id = '${one}'`)
    expect(await service.getCard(db, { cardId: one }, at(1))).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await service.getCard(db, { cardId: 'x' }, at(1))).toMatchObject({ ok: false, error: { code: 'invalid' } })
  })
})
