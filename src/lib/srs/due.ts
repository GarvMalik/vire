/**
 * When a studied card is due (the terms table in requirements.md). A learning or relearning step is
 * due at its exact time. A card in the review state is due from the start of the study day its
 * `dueAt` falls in. The repository has the same rule as SQL (`isDueSql`).
 */
import { DAY_START_HOUR, studyDayEnd, studyDayOf, type StudyDay } from '../shared/day'

export type Dueness = { state: number; dueAt: number }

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
