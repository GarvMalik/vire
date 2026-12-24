/** REQ-005: blocked practice, then drills that mix the chapters of a confusion set. */
import * as fc from 'fast-check'
import { afterAll, describe, expect, it } from 'vitest'
import * as library from '~/db/library-service.server'
import * as service from '~/db/study-service.server'
import { DRILL_MAX, DRILL_MIN, drillFor, type DrillCard } from '~/lib/srs/contrast'
import { at, cleanUp, grade, rows, start, undo, unwrap } from './helpers'
import { finish, studying, today } from './phase4-helpers'

afterAll(cleanUp)

const drillCard = (i: number, chapter: string, more: Partial<DrillCard> = {}): DrillCard => ({
  id: `c${String(i).padStart(3, '0')}`,
  noteId: `n${i}`,
  chapterId: chapter,
  stage: 'settled',
  due: false,
  retrievability: 0.9,
  ...more,
})

describe('the order of a drill', () => {
  it('REQ-005 takes settled cards of ungraded notes, one a note, due first, and mixes the chapters', async () => {
    const anyCards = fc.uniqueArray(
      fc.record({
        n: fc.nat(60),
        note: fc.nat(40),
        chapter: fc.constantFrom('a', 'b', 'c'),
        stage: fc.constantFrom('settled' as const, 'settled' as const, 'acquisition' as const),
        due: fc.boolean(),
        retrievability: fc.double({ min: 0, max: 1, noNaN: true }),
      }),
      { selector: (c) => c.n, maxLength: 60 },
    )
    await fc.assert(
      fc.asyncProperty(anyCards, fc.uniqueArray(fc.nat(40), { maxLength: 8 }), fc.boolean(), async (raw, graded, started) => {
        await Promise.resolve()
        const input = raw.map((c) => drillCard(c.n, c.chapter, { noteId: `n${c.note}`, stage: c.stage, due: c.due, retrievability: c.retrievability }))
        const gradedNotes = new Set(graded.map((n) => `n${n}`))
        const ids = drillFor({ cards: input, gradedNotes, started })
        if (!ids) return
        const out = ids.map((id) => input.find((c) => c.id === id)!)
        expect(out.length).toBeGreaterThanOrEqual(DRILL_MIN)
        expect(out.length).toBeLessThanOrEqual(DRILL_MAX)
        expect(new Set(out.map((c) => c.noteId)).size).toBe(out.length)
        expect(out.every((c) => c.stage === 'settled' && !gradedNotes.has(c.noteId))).toBe(true)
        const counts = new Map<string, number>()
        for (const c of out) counts.set(c.chapterId, (counts.get(c.chapterId) ?? 0) + 1)
        if (Math.max(...counts.values()) <= Math.ceil(out.length / 2))
          out.slice(1).forEach((c, i) => expect(c.chapterId).not.toBe(out[i]!.chapterId))
      }),
      { numRuns: 500 },
    )
  })

  it('REQ-005 needs 2 chapters with 3 settled cards until a drill of the set has been started, and always 6 cards', () => {
    const none = new Set<string>()
    const lopsided = [0, 1, 2, 3, 4, 5].map((i) => drillCard(i, 'a')).concat(drillCard(6, 'b'), drillCard(7, 'b'))
    expect(drillFor({ cards: lopsided, gradedNotes: none, started: false })).toBeNull()
    expect(drillFor({ cards: lopsided, gradedNotes: none, started: true })).toHaveLength(8)
    expect(drillFor({ cards: lopsided.slice(0, 5), gradedNotes: none, started: true })).toBeNull()
  })

  it('REQ-005 puts due cards first, and a long backlog of one chapter leaves room for the other', () => {
    const cards = [...Array(30).keys()].map((i) => drillCard(i, 'a', { due: true })).concat([30, 31, 32, 33].map((i) => drillCard(i, 'b')))
    const ids = drillFor({ cards, gradedNotes: new Set(), started: false })!
    expect(ids).toHaveLength(DRILL_MAX)
    expect(ids.filter((id) => id >= 'c030')).toHaveLength(3)
  })
})

describe('a learner', () => {
  it('REQ-005 studies in blocks of one chapter first, and is offered the mixed drill when both have settled cards', async () => {
    const { db } = await studying()
    expect((await today(db, 1)).contrast).toEqual([])
    const first = await finish(db, await start(db, at(1)), 1)
    const chapters = first.shown.slice(0, 10).map((c) => c.collection)
    // REQ-6206: A1 chapters introduce new cards in 4-card encoding blocks before rotating.
    expect(chapters).toEqual([...Array<string>(4).fill('Alpha'), ...Array<string>(4).fill('Beta'), ...Array<string>(2).fill('Alpha')])
    expect((await today(db, 1, 12)).contrast).toEqual([])

    // The second day's successful recalls settle them, but their notes are graded that day.
    expect((await today(db, 2)).contrast).toEqual([])
    await finish(db, await start(db, at(2)), 2)
    expect((await today(db, 2, 12)).contrast).toEqual([])

    const offer = (await today(db, 3)).contrast
    expect(offer.map(({ title, track, cards }) => [title, track, cards])).toEqual([['A or B', 'fi', 10]])
    const setId = offer[0]!.setId

    const ordinary = await start(db, at(3))
    let drill = unwrap(await service.startContrast(db, { setId }, at(3)))
    expect(drill.contrast).toEqual({ setId, title: 'A or B' })
    expect(drill.sessionId).not.toBe(ordinary.sessionId)
    expect(ordinary.contrast).toBeNull()
    expect(ordinary.current?.collectionAfterReveal ?? null).toBeNull()

    // Both stay open, and neither picks the other up.
    expect((await start(db, at(3, 10, 1))).sessionId).toBe(ordinary.sessionId)
    expect(unwrap(await service.startContrast(db, { setId }, at(3, 10, 1))).sessionId).toBe(drill.sessionId)
    expect((await today(db, 3, 10)).openSessionId).toBe(ordinary.sessionId)

    const seen: string[] = []
    const chaptersSeen: string[] = []
    const again = drill.current!.id
    for (let i = 0; drill.current; i++) {
      expect(i).toBeLessThan(30)
      const card = drill.current
      expect(card.collection).toBeNull()
      if (!seen.includes(card.id)) {
        seen.push(card.id)
        chaptersSeen.push(card.collectionAfterReveal!)
      }
      drill = await grade(db, drill, i === 0 ? 1 : 3, at(3, 10, 2 + i))
    }
    expect(seen).toHaveLength(10)
    expect(new Set(chaptersSeen)).toEqual(new Set(['Alpha', 'Beta']))
    chaptersSeen.slice(1, 8).forEach((c, i) => expect(c).not.toBe(chaptersSeen[i]))
    // The lapsed card came back inside the drill.
    const logs = await rows<{ n: number }>(db, `SELECT count(*) AS n FROM review_logs WHERE card_id = '${again}' AND session_id = '${drill.sessionId}'`)
    expect(logs[0]!.n).toBeGreaterThan(1)

    // The drill's grades are ordinary reviews, and the last can be taken back.
    const back = unwrap(await undo(db, drill, at(3, 11)))
    expect([back.sessionId, back.contrast?.setId]).toEqual([drill.sessionId, setId])
    expect(back.current?.collection).toBeNull()
  })

  it('REQ-005 keeps a started drill available when lapses leave a chapter short, and blocks the lapsed cards again', async () => {
    const { db } = await studying()
    for (const day of [1, 2]) await finish(db, await start(db, at(day)), day)
    const setId = (await today(db, 3)).contrast[0]!.setId
    let drill = unwrap(await service.startContrast(db, { setId }, at(3)))
    // Again the first time each Alpha card is shown, leaving its relearning steps for later.
    const lapsed = new Set<string>()
    for (let i = 0; drill.current && i < 30; i++) {
      const card = drill.current
      const miss = card.collectionAfterReveal === 'Alpha' && !lapsed.has(card.id)
      if (miss) lapsed.add(card.id)
      drill = await grade(db, drill, miss ? 1 : 3, at(3, 10, i))
    }
    expect(lapsed.size).toBeGreaterThanOrEqual(4)
    await finish(db, await start(db, at(4)), 4)
    const alpha = unwrap(await library.listCollections(db, null, at(5))).find((c) => c.title === 'Alpha')!
    expect(alpha.settled).toBeLessThan(alpha.total)
    expect((await today(db, 5)).contrast.map((c) => c.setId)).toEqual([setId])
    expect((await today(db, 5)).acquiring.map((c) => c.title)).toContain('Alpha')
  })

  it('REQ-004 leaves out of a drill every note graded that day, and refuses one with too few cards', async () => {
    const { db } = await studying()
    for (const day of [1, 2]) await finish(db, await start(db, at(day)), day)
    const setId = (await today(db, 3)).contrast[0]!.setId
    let view = await start(db, at(3))
    const graded = new Set<string>()
    while (view.current && graded.size < 7) {
      graded.add(view.current.noteId)
      view = await grade(db, view, 3, at(3, 10, graded.size))
    }
    expect((await today(db, 3, 11)).contrast).toEqual([])
    const refused = await service.startContrast(db, { setId }, at(3, 11))
    expect(refused.ok ? null : refused.error.code).toBe('invalid')
  })
})
