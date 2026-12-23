/** The numbers of the Memory view. Pure: rows in, figures out. */
import type { Track } from '../shared/card'
import { studyDayEnd, studyDayOf, type StudyDay } from '../shared/day'
import type { MemoryStats } from '../shared/memory'

export const CALIBRATION_NEEDED = 100
/** Lower edges of the calibration bins, by predicted recall. */
const RECALL_EDGES = [0, 0.7, 0.8, 0.85, 0.9, 0.95] as const
/** Lower edges of the S90 bins, in days. 3, 21 and 90 are the thresholds the app uses or names. */
export const S90_EDGES = [0, 1, 3, 7, 21, 45, 90, 180] as const
export const FORECAST_DAYS = 30

export type Outcome = { predicted: number; success: boolean }

export function calibration(outcomes: readonly Outcome[]): MemoryStats['calibration'] {
  const needed = Math.max(0, CALIBRATION_NEEDED - outcomes.length)
  if (needed > 0) return { needed, predicted: 0, actual: 0, bins: [] }
  const bins = RECALL_EDGES.map(() => ({ predicted: 0, actual: 0, count: 0 }))
  let predicted = 0
  let actual = 0
  for (const o of outcomes) {
    const bin = bins[RECALL_EDGES.findLastIndex((edge) => o.predicted >= edge)] as (typeof bins)[number]
    bin.predicted += o.predicted
    bin.actual += Number(o.success)
    bin.count++
    predicted += o.predicted
    actual += Number(o.success)
  }
  return {
    needed: 0,
    predicted: predicted / outcomes.length,
    actual: actual / outcomes.length,
    bins: bins.filter((b) => b.count > 0).map((b) => ({ predicted: b.predicted / b.count, actual: b.actual / b.count, count: b.count })),
  }
}

export function s90Histogram(cards: readonly { track: Track; s90: number }[]): MemoryStats['s90'] {
  const bins: MemoryStats['s90'] = S90_EDGES.map((from, i) => ({ from, to: S90_EDGES[i + 1] ?? null, fi: 0, en: 0 }))
  for (const card of cards) {
    const bin = bins[S90_EDGES.findLastIndex((edge) => card.s90 >= edge)]
    if (bin) bin[card.track]++
  }
  return bins
}

/** `dueAt` of the cards that have been reviewed. What is overdue counts as today. */
export function forecast(dueAt: readonly number[], now: number): MemoryStats['forecast'] {
  const days: { day: StudyDay; count: number }[] = []
  for (let day = studyDayOf(now); days.length < FORECAST_DAYS; day = studyDayOf(studyDayEnd(day))) days.push({ day, count: 0 })
  const index = new Map(days.map((d, i) => [d.day, i]))
  const today = days[0] as { day: StudyDay; count: number }
  for (const at of dueAt) {
    const day = studyDayOf(at)
    const found = day < today.day ? 0 : index.get(day)
    if (found !== undefined) (days[found] as { count: number }).count++
  }
  return days
}
