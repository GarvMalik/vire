import { describe, expect, it } from 'vitest'
import { nextChapter } from '~/components/finnish/toc'
import { filterCount, fitting, isFiltered, progressOf, seenWords } from '~/components/words/filters'
import { packGroups } from '~/components/words/groups'
import { NO_FILTERS, type CollectionSummary } from '~/lib/shared/library'

const chapter = (id: string, more: Partial<{ cefr: 'A1.1' | 'A2.1' | 'C1' | null; started: boolean; settled: number; total: number; seenAt: number | null; unread: number; inDoubt: number }> = {}) => ({
  id, cefr: null, started: false, settled: 0, total: 4, seenAt: null, unread: 0, inDoubt: 0, ...more,
})
const ids = (list: { id: string }[]) => list.map((c) => c.id).join('')

describe('REQ-027 filters on chapters', () => {
  const all = [
    chapter('a', { cefr: 'A1.1' }),
    chapter('b', { cefr: 'A2.1', started: true }),
    chapter('c', { cefr: 'A2.1', seenAt: 5 }),
    chapter('d', { cefr: 'C1', started: true, settled: 4, seenAt: 9 }),
    chapter('e', { total: 0 }),
  ]
  it('puts each in one state: a stopped chapter that has been seen is in progress', () => {
    expect(all.map(progressOf)).toEqual(['new', 'learning', 'learning', 'settled', 'new'])
  })
  it('combines level, progress and order', () => {
    expect(ids(fitting(all, NO_FILTERS))).toBe('abcde')
    expect(ids(fitting(all, { ...NO_FILTERS, level: 'A2' }))).toBe('bc')
    expect(ids(fitting(all, { ...NO_FILTERS, level: 'A2', progress: 'learning', order: 'seen' }))).toBe('cb')
    expect(ids(fitting(all, { ...NO_FILTERS, order: 'seen' }))).toBe('dcabe')
    expect(ids(all)).toBe('abcde')
  })
  it('R7.2.4 shows the chapters that hold an item nobody has read, or one in doubt', () => {
    const some = [chapter('a', { unread: 2 }), chapter('b', { inDoubt: 1, cefr: 'C1' }), chapter('c', { unread: 1, inDoubt: 1 }), chapter('d')]
    expect(ids(fitting(some, { ...NO_FILTERS, reading: 'unread' }))).toBe('ac')
    expect(ids(fitting(some, { ...NO_FILTERS, reading: 'doubt' }))).toBe('bc')
    expect(ids(fitting(some, { ...NO_FILTERS, reading: 'doubt', level: 'C1' }))).toBe('b')
  })
  it('knows when nothing is chosen', () => {
    expect([filterCount(NO_FILTERS), filterCount({ ...NO_FILTERS, level: 'A1', reading: 'unread', rudeness: 'safe', tier: 1 })]).toEqual([0, 4])
    expect([isFiltered(NO_FILTERS), isFiltered({ ...NO_FILTERS, order: 'seen' })]).toEqual([false, true])
  })
})

describe('REQ-027 when something was last seen', () => {
  const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour).getTime()
  const now = at(12, 23)
  it.each([
    [null, 'not seen yet'],
    [now, 'seen today'],
    [at(12, 23, 5), 'seen today'],
    [at(12, 23, 3), 'seen yesterday'],
    [at(12, 20), 'seen 3 days ago'],
    [at(12, 1), 'seen 3 weeks ago'],
    [at(9, 1), 'seen 3 months ago'],
    [now + 60_000, 'seen today'],
  ])('%s', (seenAt, words) => {
    expect(seenWords(seenAt, now)).toBe(words)
  })
  it('counts days and not hours over a change of the clock', () => {
    expect(seenWords(at(10, 24, 23), at(10, 26, 5))).toBe('seen 2 days ago')
    expect(seenWords(at(3, 28, 23), at(3, 30, 5))).toBe('seen 2 days ago')
  })
})

describe('R7.1.6 what is offered next, and the headings over the packs', () => {
  const one = (id: string, more: Partial<CollectionSummary> = {}): CollectionSummary => ({
    id, key: `fi.verbs.${id}`, kind: 'chapter', track: 'fi', domain: 'verbs', title: id, cefr: 'A1.1', started: false, settled: 0, total: 4, seenAt: null, unread: 0, inDoubt: 0, ...more,
  })
  it('R7.1.6 the next chapter is the easiest that has not been opened, in the order of the course', () => {
    const next = (...all: CollectionSummary[]) => nextChapter(all)?.id
    expect(next(one('a', { cefr: 'B1.1' }), one('b', { cefr: 'A1.2' }), one('c', { cefr: 'A1.2' }))).toBe('b')
    // A started one is under way, and one that was stopped is known.
    expect(next(one('a', { started: true }), one('b', { seenAt: 5 }), one('c', { cefr: 'C1' }))).toBe('c')
    // Sounds come before verbs, whatever order the list has.
    expect(next(one('a'), one('b', { domain: 'sounds' }))).toBe('b')
    // The user's own chapters and the packs are not part of the course's order.
    expect(next(one('a', { key: null }), one('b', { kind: 'deck' }), one('c', { started: true }))).toBeUndefined()
  })
  it('R7.1.6 every pack stands under exactly one heading, and later packs of a kind join it', () => {
    const pack = (id: string, key: string | null, track: 'fi' | 'en' = 'en') => one(id, { key, track, kind: 'deck' })
    const all = [pack('mine', null), pack('p', 'en.pack.precision'), pack('b2', 'en.pack.slang-british-work'), pack('b', 'en.pack.slang-british'), pack('x', 'en.pack.something'), pack('r', 'en.pack.rare-finds')]
    const groups = packGroups(all)
    expect(groups.map((g) => [g.title, g.packs.map((p) => p.id).join(' ')])).toEqual([
      ['British slang', 'b2 b'], ['Everyday idioms & reactions', 'r'], ['Precision & C1 swaps', 'p'], ['Other packs', 'x'], ['Your own decks', 'mine'],
    ])
    expect(packGroups([pack('core', 'fi.pack.core', 'fi'), pack('mine', null, 'fi')]).map((g) => g.title)).toEqual([null])
    expect(packGroups([])).toEqual([])
  })
})
