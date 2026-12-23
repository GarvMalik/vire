import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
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
