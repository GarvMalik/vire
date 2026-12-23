import { describe, expect, it } from 'vitest'
import { DAY_MS, studyDayEnd, studyDayOf } from '~/lib/shared/day'

const at = (iso: string) => new Date(iso).getTime() // no zone: local time

describe('study day', () => {
  it('starts at 04:00', () => {
    expect(studyDayOf(at('2026-12-24T03:59:59'))).toBe('2026-12-23')
    expect(studyDayOf(at('2026-12-24T04:00:00'))).toBe('2026-12-24')
  })
  it('crosses month and year ends', () => {
    expect(studyDayOf(at('2027-01-01T01:00:00'))).toBe('2026-12-31')
  })
  it('ends where the next one starts, on days with a clock change too', () => {
    for (let d = 0; d < 400; d++) {
      const day = studyDayOf(at('2026-01-01T12:00:00') + d * DAY_MS)
      const end = studyDayEnd(day)
      expect(studyDayOf(end - 1)).toBe(day)
      expect(studyDayOf(end)).not.toBe(day)
    }
  })
})
