import { describe, expect, it } from 'vitest'
import { axisTop, binRange, calibrationFigure, forecastFigure, loadFigure, retentionNotes, s90Figure, weakestSentence } from '~/components/memory/figures'
import { addedWords, addsNothing, backupKind, fitWords, newerWords, offerWords, restoreLabel } from '~/components/settings/words'
import type { FitReport, MemoryStats } from '~/lib/shared/memory'

const bins = (predicted: number, actual: number, counts: number[]): MemoryStats['calibration'] => ({
  needed: 0,
  predicted,
  actual,
  bins: counts.map((count, i) => ({ predicted: 0.75 + i * 0.1, actual: 0.6 + i * 0.1, count })),
})
const s90 = (fi: number[], en: number[] = []): MemoryStats['s90'] =>
  [0, 1, 3, 7, 21, 45, 90, 180].map((from, i, all) => ({ from, to: all[i + 1] ?? null, fi: fi[i] ?? 0, en: en[i] ?? 0 }))
const days = (counts: number[]): MemoryStats['forecast'] => Array.from({ length: 30 }, (_, i) => ({ day: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`, count: counts[i] ?? 0 }))

describe('REQ-013 the Memory figures say what their tables hold', () => {
  it('REQ-013 says how many reviews are needed instead of drawing', () => {
    expect(calibrationFigure({ needed: 100, predicted: 0, actual: 0, bins: [] })).toMatchObject({ enough: false, sentence: expect.stringContaining('100 more reviews') as string })
    expect(calibrationFigure({ needed: 1, predicted: 0, actual: 0, bins: [] }).sentence).toContain('1 more review.')
  })

  it('REQ-013 the calibration sentence, rows and hollow points agree', () => {
    const figure = calibrationFigure(bins(0.9, 0.92, [9, 1200]))
    if (!figure.enough) throw new Error()
    expect(figure.sentence).toBe('You remember a little more than predicted: 92% recalled, 90% predicted, over 1,209 reviews.')
    expect(figure.rows.at(-1)).toEqual(['All: 90%', '92%', '1,209'])
    expect(figure.points.map((p) => p.hollow)).toEqual([true, false])
    expect(figure.floor).toBeLessThanOrEqual(Math.min(...figure.points.flatMap((p) => [p.predicted, p.actual])))
    expect(calibrationFigure(bins(0.9, 0.9, [100])).sentence).toContain('as much as predicted: 90%')
    expect(calibrationFigure(bins(0.9, 0.7, [100])).sentence).toContain('You remember less than predicted')
  })

  it('REQ-013 counts cards by days at none, one and many', () => {
    expect(s90Figure(s90([])).enough).toBe(false)
    expect(s90Figure(s90([1])).sentence).toBe('1 card seen. Its recall falls to 90% within 21 days.')
    expect(s90Figure(s90([0, 0, 0, 0, 1])).sentence).toBe('1 card seen. Its recall holds for 21 days or more.')
    const many = s90Figure(s90([5, 0, 0, 0, 2000], [0, 0, 0, 0, 0, 3]))
    if (!many.enough) throw new Error()
    expect(many.sentence).toBe('2,008 cards seen. 2,003 of them hold for 21 days or more before recall falls to 90%.')
    expect(many.top).toBeGreaterThanOrEqual(2000)
    expect(many.rows[4]).toEqual(['21 to under 45 days', '2,000', '0'])
    expect(binRange({ from: 180, to: null })).toBe('180 days or more')
    expect(binRange({ from: 0, to: 1 })).toBe('under 1 day')
  })

  it('REQ-013 the forecast marks today and counts what the table shows', () => {
    expect(forecastFigure(days([])).enough).toBe(false)
    const one = forecastFigure(days([1]))
    expect(one.sentence).toContain('1 review scheduled')
    expect(one.sentence).toContain('No later day has more')
    const many = forecastFigure(days([40, 0, 60]))
    if (!many.enough) throw new Error()
    expect(many.sentence).toContain('100 reviews scheduled')
    expect(many.sentence).toContain('Today has 40')
    expect(many.sentence).toContain('is 60, on 3 Dec.')
    expect(many.rows[0]?.[0]).toContain('today')
  })

  it('REQ-013 names the chapter with most lapses, or says there are none', () => {
    const row = { collectionId: 'a', kind: 'chapter' as const, title: 'The object', track: 'fi' as const, lapses: 5, reviews: 23, setId: null }
    expect(weakestSentence([row], 40)).toBe('Most lapses in the last 90 days are in The object: 5 in 23 reviews.')
    expect(weakestSentence([], 0)).toContain('needs 1 lapse')
    expect(weakestSentence([], 1)).toContain('No lapses')
  })

  it('gives an even axis top at or above the largest value', () => {
    expect([0, 1, 3, 11, 101, 1001].map(axisTop)).toEqual([2, 2, 4, 20, 200, 2000])
  })
})

describe('REQ-003 what is said before retention is saved', () => {
  const sim = { desiredRetention: 0.95, days: [10, 30], average: 20, currentAverage: 0.4, typicalInterval: 40 }
  it('REQ-003 compares the typed value with the saved one', () => {
    expect(loadFigure(sim, 0.9).sentence).toBe('At 0.95, about 20 reviews a day over the next 90 days. The saved 0.90 gives less than 1.')
    expect(loadFigure({ ...sim, average: 1.2 }, 0.95).sentence).toContain('about 1 review a day')
    expect(loadFigure(sim, 0.95).sentence).toContain('This is the saved value.')
  })
  it('REQ-003 warns above 0.92 and tells the intervals below 0.80', () => {
    expect(retentionNotes(0.92, 40)).toEqual([])
    expect(retentionNotes(0.93, 40)[0]).toContain('Above 0.92')
    expect(retentionNotes(0.8, 40)).toEqual([])
    expect(retentionNotes(0.79, 40)[0]).toContain('about 40 days')
    // Without personal weights there is no such number, and nothing is said before the answer is there.
    expect(retentionNotes(0.79, null)[0]).toContain('cards you find hard')
    expect(retentionNotes(0.79, undefined)).toEqual([])
  })
})

describe('REQ-013 and REQ-020 words about weights, imports and copies', () => {
  it('REQ-013 recommends keeping the current weights when the fit is not better', () => {
    const report = { recommended: false } as FitReport
    expect(fitWords(report)).toContain('Keeping the current weights is recommended.')
    expect(offerWords({ usable: 12, offered: false, nextAt: 300, sets: [] })).toContain('offered at 300')
    expect(offerWords({ usable: 1, offered: false, nextAt: 300, sets: [] })).toContain('There is 1 usable review,')
  })
  it('REQ-014 counts what an import adds', () => {
    const add = { notes: 1, cards: 2, reviews: 0, collections: 1 }
    expect(addedWords(add)).toBe('1 item, 2 cards, 0 reviews, 1 chapter or deck')
    expect(addsNothing(add)).toBe(false)
    expect(addsNothing({ notes: 0, cards: 0, reviews: 0, collections: 0 })).toBe(true)
  })
  it('REQ-020 names the number of newer reviews in the confirmation', () => {
    expect(newerWords(1)).toContain('1 review is newer')
    expect(restoreLabel(1234)).toBe('Restore and set aside 1,234 reviews')
    expect(restoreLabel(0)).toBe('Restore this copy')
    expect(backupKind({ kind: 'change', name: 'change-20261223-120000-due-dates.db' })).toBe('Made before due dates were moved')
  })
})
