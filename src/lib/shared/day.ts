/** A study day runs from 04:00 to 04:00 local (or IANA timezone) time and is named by the date it starts on. */
export type StudyDay = string // YYYY-MM-DD

export const DAY_START_HOUR = 4
export const DAY_MS = 86_400_000

const pad = (n: number) => String(n).padStart(2, '0')
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat | null {
  const cached = formatters.get(timeZone)
  if (cached) return cached
  try {
    const made = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(timeZone, made)
    return made
  } catch {
    return null
  }
}

export function isValidTimeZone(timeZone: string): boolean {
  return formatterFor(timeZone) !== null
}

export function studyDayOf(ms: number, timeZone?: string): StudyDay {
  if (timeZone) {
    const fmt = formatterFor(timeZone)
    if (fmt) {
      const parts = fmt.formatToParts(new Date(ms))
      const num = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === type)?.value ?? 0)
      const y = num('year')
      const m = num('month')
      const d = num('day')
      const h = num('hour') % 24
      const start = new Date(Date.UTC(y, m - 1, d - (h < DAY_START_HOUR ? 1 : 0)))
      return `${start.getUTCFullYear()}-${pad(start.getUTCMonth() + 1)}-${pad(start.getUTCDate())}`
    }
  }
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

/** Shifts a YYYY-MM-DD study day by whole calendar days (DST-safe). */
export function addStudyDays(day: StudyDay, days: number): StudyDay {
  const [y, m, d] = day.split('-').map(Number)
  if (y === undefined || m === undefined || d === undefined) throw new Error(`Bad study day: ${day}`)
  const shifted = new Date(Date.UTC(y, m - 1, d + Math.trunc(days)))
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`
}
