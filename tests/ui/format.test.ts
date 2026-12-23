import { describe, expect, it } from 'vitest'
import { dayName, longInterval, progressWords, promptType, shortInterval, whenAt } from '~/components/review/format'

const MIN = 60_000
const DAY = 1440 * MIN

it('REQ-001 the count in review moves with every new answer', () => {
  expect([[52, 0], [52, 1], [38, 38]].map(([remaining = 0, returning = 0]) => progressWords({ remaining, returning }))).toEqual(['52 left', '52 left, 1 of them coming back', '38 left, all coming back'])
})

it('sets a sentence to be read and a headword to be seen, in questions and in answers', () => {
  expect(promptType('pöytä')).toContain('type-headword')
  for (const sentence of ['Kirja on ___.', 'We often eat potatoes.', 'the company that rents out the flats here']) expect(promptType(sentence)).toBe('type-reading')
})

describe('intervals and times', () => {
  it('writes intervals in the largest unit that reads well', () => {
    expect([10 * MIN, 5 * 60 * MIN, 2 * DAY, 12 * DAY, 90 * DAY, 365 * DAY].map(shortInterval)).toEqual(['10m', '5h', '2d', '12d', '3mo', '1y'])
    expect(shortInterval(1000)).toBe('1m')
    expect(shortInterval(59.6 * MIN)).toBe('1h')
    expect(longInterval(DAY)).toBe('1 day')
    expect(longInterval(10 * MIN)).toBe('10 minutes')
  })

  it('says when the next card is', () => {
    const now = new Date(2026, 11, 23, 12, 0).getTime()
    expect(whenAt(new Date(2026, 11, 23, 14, 10).getTime(), now)).toBe('at 14:10')
    expect(whenAt(new Date(2026, 11, 24, 9, 0).getTime(), now)).toBe('tomorrow at 09:00')
    expect(whenAt(new Date(2027, 0, 2, 9, 5).getTime(), now)).toBe('on 2 January at 09:05')
  })

  it('names a study day', () => {
    expect(dayName('2026-12-23')).toBe('Wed 23 December')
  })
})
