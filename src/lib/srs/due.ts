/**
 * When a studied card is due (the terms table in requirements.md). A learning or relearning step is
 * due at its exact time. A card in the review state is due from the start of the study day its
 * `dueAt` falls in. The repository has the same rule as SQL (`isDueSql`).
 */
import { DAY_MS, DAY_START_HOUR, studyDayEnd, studyDayOf, type StudyDay } from '../shared/day'

export type Dueness = { state: number; dueAt: number }

export const DISPERSION_MIN_DAYS = 4
export const DISPERSION_MAX_SHIFT_DAYS = 7

export function studyDayStart(day: StudyDay): number {
  const [y, m, d] = day.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined) throw new Error(`Bad study day: ${day}`)
  return new Date(y, m - 1, d, DAY_START_HOUR).getTime()
}

/** `day` is the session's study day, which can be earlier than the day `now` is in. A new card is never due. */
export function isDue(card: Dueness, now: number, day: StudyDay): boolean {
  if (card.state === 0) return false
  return card.state === 2 ? card.dueAt < studyDayEnd(day) : card.dueAt <= now
}

/** The first moment a studied card can be offered. */
export const availableAt = (card: Dueness): number => (card.state === 2 ? studyDayStart(studyDayOf(card.dueAt)) : card.dueAt)

/**
 * REQ-6204: when a mature review card (`scheduledDays >= 4`) would land on the same study day as
 * an active sibling of the same note, offset it by at least one day without breaking interval bounds.
 */
export function disperseSiblingDueAt(
  dueAt: number,
  scheduledDays: number,
  siblingDueDays: ReadonlySet<StudyDay>,
  maximumIntervalDays: number,
  timeZone?: string,
): { dueAt: number; scheduledDays: number } {
  if (scheduledDays < DISPERSION_MIN_DAYS || siblingDueDays.size === 0) return { dueAt, scheduledDays }
  if (!siblingDueDays.has(studyDayOf(dueAt, timeZone))) return { dueAt, scheduledDays }

  for (let delta = 1; delta <= DISPERSION_MAX_SHIFT_DAYS; delta++) {
    for (const offset of [delta, -delta]) {
      const candidateDays = scheduledDays + offset
      if (candidateDays < 1 || candidateDays > maximumIntervalDays) continue
      const candidateDueAt = dueAt + offset * DAY_MS
      if (!siblingDueDays.has(studyDayOf(candidateDueAt, timeZone))) {
        return { dueAt: candidateDueAt, scheduledDays: candidateDays }
      }
    }
  }
  const fallbackOffset = scheduledDays + 1 <= maximumIntervalDays ? 1 : scheduledDays > 1 ? -1 : 0
  return { dueAt: dueAt + fallbackOffset * DAY_MS, scheduledDays: scheduledDays + fallbackOffset }
}
