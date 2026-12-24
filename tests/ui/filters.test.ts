import { describe, expect, it } from 'vitest'
import { fitting, isFiltered, progressOf, seenWords } from '~/components/words/filters'
import { NO_FILTERS } from '~/lib/shared/library'

const chapter = (id: string, more: Partial<{ cefr: 'A1.1' | 'A2.1' | 'C1' | null; started: boolean; settled: number; total: number; seenAt: number | null }> = {}) => ({
  id, cefr: null, started: false, settled: 0, total: 4, seenAt: null, ...more,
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
  it('knows when nothing is chosen', () => {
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
