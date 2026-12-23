/** A study day runs from 04:00 to 04:00 local time and is named by the date it starts on. */
export type StudyDay = string // YYYY-MM-DD

export const DAY_START_HOUR = 4
export const DAY_MS = 86_400_000

const pad = (n: number) => String(n).padStart(2, '0')

export function studyDayOf(ms: number): StudyDay {
  const d = new Date(ms)
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getHours() < DAY_START_HOUR ? 1 : 0))
  return `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
}

/** The first millisecond after the given study day. Uses calendar arithmetic, so clock changes are handled. */
export function studyDayEnd(day: StudyDay): number {
  const [y, m, d] = day.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined) throw new Error(`Bad study day: ${day}`)
  return new Date(y, m - 1, d + 1, DAY_START_HOUR).getTime()
}
