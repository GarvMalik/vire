/** Intervals and times as the interface writes them. Pure: the time is passed in. */
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

type Unit = { n: number; short: string; long: string }

function unit(ms: number): Unit {
  const of = (n: number, short: string, long: string): Unit => ({ n, short, long })
  const minutes = Math.max(1, Math.round(ms / MIN))
  if (minutes < 60) return of(minutes, 'm', 'minute')
  const hours = Math.round(ms / HOUR)
  if (hours < 24) return of(hours, 'h', 'hour')
  const days = Math.round(ms / DAY)
  if (days < 31) return of(days, 'd', 'day')
  const months = Math.round(ms / (DAY * 30.44))
  if (months < 12) return of(months, 'mo', 'month')
  return of(Math.round((ms / (DAY * 365.25)) * 10) / 10, 'y', 'year')
}

/** `10m`, `2d`, `3mo` */
export function shortInterval(ms: number): string {
  const u = unit(ms)
  return `${u.n}${u.short}`
}

/** `10 minutes`, for screen readers and sentences. */
export function longInterval(ms: number): string {
  const u = unit(ms)
  return `${u.n} ${u.long}${u.n === 1 ? '' : 's'}`
}

const clock = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** `at 14:10`, `tomorrow at 09:00`, `on 2 January at 09:00` */
export function whenAt(at: number, now: number): string {
  const then = new Date(at)
  const days = Math.round((midnight(then) - midnight(new Date(now))) / DAY)
  if (days <= 0) return `at ${clock(then)}`
  if (days === 1) return `tomorrow at ${clock(then)}`
  return `on ${then.getDate()} ${MONTHS[then.getMonth()]} at ${clock(then)}`
}

/** `Wed 23 December` from a study day such as `2026-12-23`. */
export function dayName(studyDay: string): string {
  const [y, m, d] = studyDay.split('-').map(Number)
  const date = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1)
  return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`
}

/** `52 left, 14 of them coming back`. The first number is the one Today shows (REQ-024). An answer changes one or the other. */
export function progressWords({ remaining, returning }: { remaining: number; returning: number }): string {
  const left = `${Math.max(1, remaining)} left`
  if (returning === 0) return left
  return returning < remaining ? `${left}, ${returning} of them coming back` : `${left}, all coming back`
}

/** A sentence is set to be read, a headword to be seen. Headwords do not hyphenate; a long one steps down a size on a narrow screen. */
export function promptType(text: string): string {
  if (text.includes('___') || /[.?!]$/.test(text) || text.length > 40) return 'type-reading'
  return text.length > 18 ? 'type-title lg:type-headword hyphens-none' : 'type-headword hyphens-none'
}

/** A gloss without quotes of its own, and with curly apostrophes, ready to be quoted. */
export function plainGloss(text: string): string {
  return text
    .trim()
    .replace(/^['‘"“](.*)['’"”]$/s, '$1')
    .replace(/'/g, '’')
}
