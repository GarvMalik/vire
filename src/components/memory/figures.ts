/**
 * What the Memory figures say. Pure: each sentence, table and chart is made here from the same
 * numbers, so that they cannot disagree. No sentence judges the learner.
 */
import type { LoadSimulation, MemoryStats } from '~/lib/shared/memory'

export const count = (n: number) => n.toLocaleString('en-GB')
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`
export const percent = (share: number) => `${Math.round(share * 100)}%`

/** `23 Dec`, from a study day. */
export const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/** The end of a count axis: even, so that the middle line is a whole number. */
export function axisTop(max: number): number {
  for (let unit = 1; ; unit *= 10) {
    for (const step of [2, 4, 6, 8, 10]) if (step * unit >= max) return step * unit
  }
}

/** Fewer reviews than this make a point hollow (DESIGN.md 4.6). */
export const HOLLOW_BELOW = 10

export function calibrationFigure(c: MemoryStats['calibration']) {
  if (c.needed > 0) {
    return {
      enough: false as const,
      sentence: `This figure needs ${plural(c.needed, 'more review')}. It counts the first review of a day for cards that are past their learning steps.`,
    }
  }
  const total = c.bins.reduce((n, b) => n + b.count, 0)
  const difference = Math.round(c.actual * 100) - Math.round(c.predicted * 100)
  const how = difference === 0 ? 'You remember as much as predicted' : `You remember ${Math.abs(difference) <= 4 ? 'a little ' : ''}${difference > 0 ? 'more' : 'less'} than predicted`
  const points = c.bins.map((b) => ({ ...b, hollow: b.count < HOLLOW_BELOW }))
  const lowest = Math.min(0.8, ...c.bins.flatMap((b) => [b.predicted, b.actual]))
  return {
    enough: true as const,
    sentence: `${how}: ${percent(c.actual)} recalled, ${percent(c.predicted)} predicted, over ${plural(total, 'review')}.`,
    points,
    /** Both axes run from here to 100%. */
    floor: Math.floor(lowest * 10) / 10,
    rows: [
      ...points.map((b) => [percent(b.predicted), percent(b.actual), count(b.count)]),
      ['All: ' + percent(c.predicted), percent(c.actual), count(total)],
    ],
  }
}

type Bin = MemoryStats['s90'][number]
export const binRange = ({ from, to }: Pick<Bin, 'from' | 'to'>) =>
  to === null ? `${from} days or more` : from === 0 ? `under ${plural(to, 'day')}` : `${from} to under ${to} days`
export const binTick = ({ from, to }: Pick<Bin, 'from' | 'to'>) => (to === null ? `${from}+` : String(from))

/** 21 days is where a card can no longer be a leech (REQ-008); it is the lower edge of a bin. */
const HOLDS = 21

export function s90Figure(bins: MemoryStats['s90']) {
  const total = (of: readonly Bin[]) => of.reduce((n, b) => n + b.fi + b.en, 0)
  const seen = total(bins)
  if (seen === 0) return { enough: false as const, sentence: 'This figure needs 1 review. It shows each card you have seen.' }
  const long = total(bins.filter((b) => b.from >= HOLDS))
  const sentence =
    seen === 1
      ? `1 card seen. Its recall ${long === 1 ? 'holds for 21 days or more' : 'falls to 90% within 21 days'}.`
      : `${count(seen)} cards seen. ${long === 0 ? 'None of them holds' : `${count(long)} of them ${long === 1 ? 'holds' : 'hold'}`} for 21 days or more before recall falls to 90%.`
  return {
    enough: true as const,
    sentence,
    top: axisTop(Math.max(...bins.flatMap((b) => [b.fi, b.en]))),
    rows: bins.map((b) => [binRange(b), count(b.fi), count(b.en)]),
  }
}

export function forecastFigure(days: MemoryStats['forecast']) {
  const total = days.reduce((n, d) => n + d.count, 0)
  const today = days[0]?.count ?? 0
  if (total === 0) return { enough: false as const, sentence: 'No reviews are scheduled in the next 30 days. This figure needs 1 card that has been reviewed.' }
  const busiest = days.reduce((a, b) => (b.count > a.count ? b : a))
  return {
    enough: true as const,
    sentence: `${plural(total, 'review')} scheduled in the next 30 days, without new cards. Today has ${count(today)}, with anything overdue. Study may bring fewer, as cards of the same word are kept for different days. ${busiest === days[0] ? 'No later day has more' : `The most on one day is ${count(busiest.count)}, on ${dayLabel(busiest.day)}`}.`,
    top: axisTop(busiest.count),
    rows: days.map((d, i) => [i === 0 ? `${dayLabel(d.day)}, today` : dayLabel(d.day), count(d.count)]),
  }
}

export function weakestSentence(weakest: MemoryStats['weakest'], reviews: number): string {
  const first = weakest[0]
  if (first) return `Most lapses in the last 90 days are in ${first.title}: ${count(first.lapses)} in ${plural(first.reviews, 'review')}.`
  return reviews === 0
    ? 'This figure needs 1 lapse: Again on a card that is past its learning steps.'
    : 'No lapses in the last 90 days. A lapse is Again on a card that is past its learning steps.'
}

const average = (n: number) => (n > 0 && n < 1 ? 'less than 1' : `about ${count(Math.round(n))}`)
export const retentionText = (n: number) => n.toFixed(2)

export function loadFigure(sim: LoadSimulation, saved: number) {
  const now = `At ${retentionText(sim.desiredRetention)}, ${average(sim.average)} ${Math.round(sim.average) === 1 || (sim.average > 0 && sim.average < 1) ? 'review' : 'reviews'} a day over the next 90 days.`
  return {
    sentence: sim.desiredRetention === saved ? `${now} This is the saved value.` : `${now} The saved ${retentionText(saved)} gives ${average(sim.currentAverage)}.`,
    top: axisTop(Math.max(...sim.days)),
    empty: sim.days.every((n) => n === 0),
    rows: sim.days.map((n, i) => [i === 0 ? 'Today' : `Day ${i + 1}`, count(n)]),
  }
}

/** The notes of REQ-003 under the slider. `typicalInterval` is undefined until it is known. */
export function retentionNotes(value: number, typicalInterval: number | null | undefined): string[] {
  const notes: string[] = []
  if (value > 0.92) notes.push('Above 0.92 the number of reviews grows quickly.')
  if (value < 0.8 && typicalInterval !== undefined)
    notes.push(
      typicalInterval === null
        ? 'Below 0.80 cards you find hard wait longer, and you forget more of them.'
        : `Below 0.80 the gaps grow long: a card always graded Good reaches its fourth review after about ${plural(typicalInterval, 'day')}.`,
    )
  return notes
}
