import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { DAY_MS, studyDayOf } from '~/lib/shared/day'
import { disperseSiblingDueAt } from '~/lib/srs/due'
import { buildQueue, type QueueCard, type QueueInput } from '~/lib/srs/queue'
import { estimateMinutes, nextCard, progress } from '~/lib/srs/session'

const NOW = new Date(2026, 11, 1, 10).getTime()
const card = (id: string, more: Partial<QueueCard> = {}): QueueCard => ({
  id,
  noteId: `n-${id}`,
  track: 'fi',
  stage: 'settled',
  state: more.stage === 'new' ? 0 : 2,
  dueAt: NOW - 86_400_000,
  retrievability: 0.8,
  collectionId: 'a',
  collectionPosition: 0,
  notePosition: 0,
  ...more,
})
const input = (cards: QueueCard[], more: Partial<QueueInput> = {}): QueueInput => ({
  cards,
  gradedToday: [],
  newIntroducedToday: { fi: 0, en: 0 },
  newPerDay: { fi: 10, en: 5 },
  usualDailyLoad: 0,
  now: NOW,
  studyDay: '2026-12-01',
  ...more,
})
const many = (n: number, prefix: string, more: Partial<QueueCard> = {}) =>
  Array.from({ length: n }, (_, i) => card(`${prefix}${String(i).padStart(3, '0')}`, more))

describe('queue', () => {
  it('REQ-004 one card per note, the one with the lowest predicted recall, never a sibling of one graded today', () => {
    const cards = [
      card('a', { noteId: 'x', retrievability: 0.9 }),
      card('b', { noteId: 'x', retrievability: 0.4, stage: 'acquisition' }),
      card('c', { noteId: 'y' }),
      card('d', { noteId: 'y', stage: 'new' }),
      card('e', { noteId: 'z' }),
      card('f', { noteId: 'w', state: 1, stage: 'acquisition' }),
    ]
    const graded = [{ cardId: 'other', noteId: 'z' }, { cardId: 'f', noteId: 'w' }]
    expect(buildQueue(input(cards, { gradedToday: graded })).ids).toEqual(['b', 'f', 'c'])
  })

  it('REQ-004 holds for any mix of cards', () => {
    const arb = fc.array(
      fc.record({ note: fc.integer({ min: 0, max: 8 }), stage: fc.constantFrom('new' as const, 'acquisition' as const, 'settled' as const), r: fc.double({ min: 0, max: 1, noNaN: true }), due: fc.boolean() }),
      { maxLength: 40 },
    )
    void fc.assert(
      fc.property(arb, (specs) => {
        const cards = specs.map((s, i) => card(`c${i}`, { noteId: `n${s.note}`, stage: s.stage, retrievability: s.r, dueAt: s.due ? NOW - 1 : NOW + 86_400_000 }))
        const ids = buildQueue(input(cards)).ids
        const notes = ids.map((id) => cards.find((c) => c.id === id)!.noteId)
        expect(new Set(notes).size).toBe(notes.length)
      }),
    )
  })

  it('REQ-005 acquisition and new cards come first in blocks of 8 from one chapter, then settled cards, weakest first', () => {
    const a = many(12, 'a', { stage: 'acquisition' })
    const b = many(3, 'b', { stage: 'new', collectionId: 'b', collectionPosition: 1 })
    const s = [card('s1', { retrievability: 0.9 }), card('s2', { retrievability: 0.2 })]
    const ids = buildQueue(input([...s, ...b, ...a])).ids
    expect(ids.map((id) => id[0]).join('')).toBe('aaaaaaaabbbaaaass')
    expect(ids.slice(-2)).toEqual(['s2', 's1'])
  })

  it('REQ-024 respects the daily new limits per track, less what was already introduced', () => {
    const cards = [...many(20, 'f', { stage: 'new' }), ...many(20, 'e', { stage: 'new', track: 'en' })]
    expect(buildQueue(input(cards)).fresh).toEqual({ fi: 10, en: 5 })
    expect(buildQueue(input(cards, { newIntroducedToday: { fi: 8, en: 9 } })).fresh).toEqual({ fi: 2, en: 0 })
  })

  it('REQ-024 a backlog over two days of usual load holds new cards back', () => {
    const due = many(61, 'd')
    const cards = [...due, card('new', { stage: 'new' })]
    const held = buildQueue(input(cards, { usualDailyLoad: 30 }))
    expect([held.newHeldBack, held.ids.length]).toEqual([true, 61])
    expect(buildQueue(input(cards.slice(1), { usualDailyLoad: 30 })).newHeldBack).toBe(false)
    // Little history: a handful of overdue cards is not a backlog.
    expect(buildQueue(input(cards.slice(-10))).newHeldBack).toBe(false)
  })

  it('REQ-6205 B5 interleaves settled due cards across >= 3 chapters with zero consecutive same-chapter cards over 1,000 randomized runs', async () => {
    const arb = fc.array(
      fc.record({
        chapter: fc.constantFrom('ch1', 'ch2', 'ch3', 'ch4'),
        r: fc.double({ min: 0.1, max: 0.95, noNaN: true }),
      }),
      { minLength: 6, maxLength: 36 },
    )
    await fc.assert(
      fc.property(arb, (specs) => {
        const cards = specs.map((s, i) =>
          card(`s${String(i).padStart(3, '0')}`, {
            stage: 'settled',
            collectionId: s.chapter,
            retrievability: s.r,
          }),
        )
        const counts = new Map<string, number>()
        for (const c of cards) counts.set(c.collectionId, (counts.get(c.collectionId) ?? 0) + 1)
        if (counts.size < 3) return
        const ids = buildQueue(input(cards)).ids
        const ordered = ids.map((id) => cards.find((c) => c.id === id)!)
        expect(ordered).toHaveLength(cards.length)
        if (Math.max(...counts.values()) <= Math.ceil(ordered.length / 2)) {
          for (let i = 1; i < ordered.length; i++) {
            expect(ordered[i]!.collectionId).not.toBe(ordered[i - 1]!.collectionId)
          }
        }
      }),
      { numRuns: 1000 },
    )
  })

  it('REQ-6205 serves Finnish and English settled due cards in calm configurable micro-blocks (default 7)', () => {
    const fi = Array.from({ length: 14 }, (_, i) =>
      card(`fi-${String(i).padStart(2, '0')}`, {
        track: 'fi',
        collectionId: `fi-c${i % 3}`,
        retrievability: 0.5 + i * 0.01,
      }),
    )
    const en = Array.from({ length: 14 }, (_, i) =>
      card(`en-${String(i).padStart(2, '0')}`, {
        track: 'en',
        collectionId: `en-c${i % 3}`,
        retrievability: 0.55 + i * 0.01,
      }),
    )
    const ids = buildQueue(input([...fi, ...en])).ids
    const tracks = ids.map((id) => (id.startsWith('fi-') ? 'fi' : 'en'))
    expect(tracks.slice(0, 7).every((t) => t === 'fi')).toBe(true)
    expect(tracks.slice(7, 14).every((t) => t === 'en')).toBe(true)
    expect(tracks.slice(14, 21).every((t) => t === 'fi')).toBe(true)
    expect(tracks.slice(21, 28).every((t) => t === 'en')).toBe(true)

    const custom = buildQueue(input([...fi, ...en], { languageMicroBlockSize: 5 })).ids
    const customTracks = custom.map((id) => (id.startsWith('fi-') ? 'fi' : 'en'))
    expect(customTracks.slice(0, 5).every((t) => t === 'fi')).toBe(true)
    expect(customTracks.slice(5, 10).every((t) => t === 'en')).toBe(true)
  })

  it('REQ-6206 blocks new A1 cards in tighter 3-5 card encoding chunks (default 4) before rotating chapters', () => {
    const a1First = many(6, 'a', { stage: 'new', collectionId: 'a1-ch1', collectionPosition: 0, cefr: 'A1.1' })
    const a1Second = many(6, 'b', { stage: 'new', collectionId: 'a1-ch2', collectionPosition: 1, cefr: 'A1.2' })
    const ids = buildQueue(input([...a1First, ...a1Second], { newPerDay: { fi: 12, en: 5 } })).ids
    expect(ids.map((id) => id[0]).join('')).toBe('aaaabbbbaabb')

    const custom = buildQueue(input([...a1First, ...a1Second], { newPerDay: { fi: 12, en: 5 }, a1NewBlockSize: 3 })).ids
    expect(custom.map((id) => id[0]).join('')).toBe('aaabbbaaabbb')
  })

  it('REQ-6204 disperses mature sibling due dates by at least 1 day when colliding with an active sibling', () => {
    const dueAt = NOW + 10 * DAY_MS
    const targetDay = studyDayOf(dueAt)
    const shifted = disperseSiblingDueAt(dueAt, 10, new Set([targetDay]), 365)
    expect(studyDayOf(shifted.dueAt)).not.toBe(targetDay)
    expect(Math.abs(shifted.dueAt - dueAt)).toBeGreaterThanOrEqual(DAY_MS)
    expect(shifted.scheduledDays).toBe(11)

    // Short intervals (< 4 days) are left untouched by mature dispersion.
    const young = disperseSiblingDueAt(NOW + 2 * DAY_MS, 2, new Set([studyDayOf(NOW + 2 * DAY_MS)]), 365)
    expect(young.dueAt).toBe(NOW + 2 * DAY_MS)
    expect(young.scheduledDays).toBe(2)
  })

  it('R7.5.1 introduces Tier 1 before Tier 2 before Tier 3 inside tiered packs', () => {
    const tiered = [
      card('t3', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 0, tier: 3 }),
      card('t2', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 1, tier: 2 }),
      card('t1a', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 2, tier: 1 }),
      card('t1b', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 3, tier: 1 }),
    ]
    expect(buildQueue(input(tiered, { newPerDay: { fi: 10, en: 3 } })).ids).toEqual(['t1a', 't1b', 't2'])
  })

  it('R7.5.1 round-robins new cards across started packs when mixNewPacks is enabled, while preserving default order when off', () => {
    const packA = [
      card('a1', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 0, tier: 1 }),
      card('a2', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 1, tier: 2 }),
      card('a3', { stage: 'new', track: 'en', collectionId: 'uk', collectionPosition: 0, notePosition: 2, tier: 3 }),
    ]
    const packB = [
      card('b1', { stage: 'new', track: 'en', collectionId: 'us', collectionPosition: 1, notePosition: 0, tier: 1 }),
      card('b2', { stage: 'new', track: 'en', collectionId: 'us', collectionPosition: 1, notePosition: 1, tier: 2 }),
    ]
    const packC = [
      card('c1', { stage: 'new', track: 'en', collectionId: 'genz', collectionPosition: 2, notePosition: 0, tier: 1 }),
    ]
    const all = [...packA, ...packB, ...packC]
    // Off (default): finishes pack A before moving to pack B.
    expect(buildQueue(input(all, { newPerDay: { fi: 10, en: 4 }, mixNewPacks: false })).ids).toEqual(['a1', 'a2', 'a3', 'b1'])
    // On: takes round-robin from uk, us, genz, then second card from uk (Tier 1s first!).
    const mixed = buildQueue(input(all, { newPerDay: { fi: 10, en: 4 }, mixNewPacks: true }))
    expect(mixed.fresh.en).toBe(4)
    expect(new Set(mixed.ids)).toEqual(new Set(['a1', 'b1', 'c1', 'a2']))
  })

  it('R7.5.1 with more packs than new cards a day, every started pack gets its turn, on whatever days the user studies', () => {
    let cards = Array.from({ length: 10 }, (_, p) =>
      Array.from({ length: 10 }, (_, n) => card(`p${p}-${n}`, { stage: 'new', track: 'en', collectionId: `p${p}`, collectionPosition: p, notePosition: n })),
    ).flat()
    const counts = () => Array.from({ length: 10 }, (_, p) => cards.filter((c) => c.collectionId === `p${p}` && c.stage !== 'new').length)
    const session = () => {
      const { ids } = buildQueue(input(cards.map((c) => (c.stage === 'new' ? c : { ...c, dueAt: NOW + 9 * 86_400_000 })), { newPerDay: { fi: 0, en: 3 }, mixNewPacks: true }))
      cards = cards.map((c) => (ids.includes(c.id) ? { ...c, stage: 'settled' as const, state: 2 } : c))
      return ids
    }
    expect(session()).toEqual(['p0-0', 'p1-0', 'p2-0'])
    expect(session()).toEqual(['p3-0', 'p4-0', 'p5-0'])
    for (let i = 0; i < 8; i++) session()
    expect(counts()).toEqual(Array.from({ length: 10 }, () => 3))
  })
})

describe('session order', () => {
  const q = { id: 'q', noteId: '1' }
  const step = (dueAt: number) => ({ id: 'l', noteId: '2', dueAt })
  const next = (queue: (typeof q)[], learning: ReturnType<typeof step>[]) => nextCard({ queue, learning, pinned: null }, NOW)?.id

  it('REQ-001 a learning step that falls due comes first; an early one only when nothing else is left', () => {
    expect(next([q], [step(NOW)])).toBe('l')
    expect(next([q], [step(NOW + 1)])).toBe('q')
    expect(next([], [step(NOW + 10 * 60_000)])).toBe('l')
    expect(next([], [step(NOW + 10 * 60_000 + 1)])).toBeUndefined()
  })

  it('REQ-004 upcoming is never a sibling of the current card', () => {
    const view = progress({ queue: [q, { id: 'r', noteId: '1' }, { id: 's', noteId: '3' }], learning: [], pinned: null }, NOW)
    expect([view.current?.id, view.upcoming?.id, view.remaining]).toEqual(['q', 's', 2])
    // An answered card that comes back is counted apart, unless undo has put it in front again.
    const back = { id: 'b', noteId: '9', dueAt: NOW + 60_000 }
    const counts = ({ remaining, returning }: ReturnType<typeof progress>) => [remaining, returning]
    expect(counts(progress({ queue: [q], learning: [back], pinned: null }, NOW))).toEqual([2, 1])
    expect(counts(progress({ queue: [q], learning: [back], pinned: back }, NOW))).toEqual([2, 0])
  })

  it('REQ-024 estimates from the median answer time, else 20 seconds a card', () => {
    expect(estimateMinutes(30, [])).toBe(10)
    expect(estimateMinutes(30, [5000, 6000, 900_000])).toBe(3)
  })
})
