/** Queue building, architecture.md section 4 steps 1 to 5 (REQ-004, REQ-005, REQ-024). Pure. */
import type { Track } from '../shared/card'
import type { StudyDay } from '../shared/day'
import type { Stage } from '../shared/scheduling'
import { isDue, studyDayStart } from './due'

export const BLOCK_SIZE = 8
export const BACKLOG_DAYS = 2
/** Stands in for the usual daily load while there is little history, so that a few overdue cards are not a backlog. */
export const MIN_USUAL_LOAD = 20

export type QueueCard = {
  id: string
  noteId: string
  track: Track
  stage: Stage
  state: number
  dueAt: number
  /** Predicted recall now, 0 for a new card. */
  retrievability: number
  /** The chapter or deck the card is blocked under. */
  collectionId: string
  collectionPosition: number
  notePosition: number
}

export type QueueInput = {
  /** Every card that is neither suspended nor deleted, or at least every one that is new or due. */
  cards: readonly QueueCard[]
  /** Cards graded this study day, from log rows that are not rolled back. */
  gradedToday: readonly { cardId: string; noteId: string }[]
  newIntroducedToday: Record<Track, number>
  newPerDay: Record<Track, number>
  /** Average cards reviewed per study day, lately. */
  usualDailyLoad: number
  now: number
  studyDay: StudyDay
}

export type Queue = {
  ids: string[]
  due: Record<Track, number>
  fresh: Record<Track, number>
  newHeldBack: boolean
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const byRecall = (a: QueueCard, b: QueueCard) => a.retrievability - b.retrievability || a.dueAt - b.dueAt || byText(a.id, b.id)
const byPosition = (a: QueueCard, b: QueueCard) =>
  a.collectionPosition - b.collectionPosition || a.notePosition - b.notePosition || byText(a.id, b.id)

/** Notes that a card may not be shown for today, because a different card of theirs was graded. */
export function gradedNotes(gradedToday: QueueInput['gradedToday']): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const g of gradedToday) map.set(g.noteId, (map.get(g.noteId) ?? new Set()).add(g.cardId))
  return map
}

export const isBuried = (card: { id: string; noteId: string }, graded: Map<string, Set<string>>): boolean => {
  const ids = graded.get(card.noteId)
  return ids !== undefined && (ids.size > 1 || !ids.has(card.id))
}

export function buildQueue(input: QueueInput): Queue {
  const graded = gradedNotes(input.gradedToday)
  const taken = new Set<string>()
  const onePerNote = (cards: QueueCard[]) =>
    cards.filter((c) => {
      if (taken.has(c.noteId)) return false
      taken.add(c.noteId)
      return true
    })

  // A review card graded today is done for the day, even if its new due time falls within it (a 25-hour day).
  const done = new Set(input.gradedToday.map((g) => g.cardId))
  const dayStart = studyDayStart(input.studyDay)

  // Steps 1 to 3: due, not buried, one card per note, the one with the lowest predicted recall.
  const due = onePerNote(
    input.cards
      .filter((c) => isDue(c, input.now, input.studyDay) && !(c.state === 2 && done.has(c.id)) && !isBuried(c, graded))
      .sort(byRecall),
  )

  // Step 4: new cards up to the daily limits, unless there is a backlog.
  const overdue = due.filter((c) => c.dueAt < dayStart).length
  const newHeldBack = overdue > BACKLOG_DAYS * Math.max(input.usualDailyLoad, MIN_USUAL_LOAD)
  const room: Record<Track, number> = {
    fi: newHeldBack ? 0 : Math.max(0, input.newPerDay.fi - input.newIntroducedToday.fi),
    en: newHeldBack ? 0 : Math.max(0, input.newPerDay.en - input.newIntroducedToday.en),
  }
  const fresh: QueueCard[] = []
  for (const c of input.cards.filter((c) => c.stage === 'new' && !graded.has(c.noteId)).sort(byPosition)) {
    if (room[c.track] === 0 || taken.has(c.noteId)) continue
    taken.add(c.noteId)
    room[c.track] -= 1
    fresh.push(c)
  }

  // Step 5: acquisition and new cards first, in blocks from one chapter; then settled, mixed.
  const learning = [...due.filter((c) => c.stage === 'acquisition'), ...fresh]
  const settled = due.filter((c) => c.stage === 'settled')
  const count = (cards: QueueCard[]) => ({
    fi: cards.filter((c) => c.track === 'fi').length,
    en: cards.filter((c) => c.track === 'en').length,
  })
  return { ids: [...blocks(learning), ...settled].map((c) => c.id), due: count(due), fresh: count(fresh), newHeldBack }
}

/** Blocks of up to 8 from one chapter. Chapters take turns, so two blocks of one chapter do not merge needlessly. */
function blocks(cards: QueueCard[]): QueueCard[] {
  const chapters = new Map<string, QueueCard[]>()
  for (const c of [...cards].sort((a, b) => a.collectionPosition - b.collectionPosition || byText(a.collectionId, b.collectionId))) {
    const list = chapters.get(c.collectionId)
    if (list) list.push(c)
    else chapters.set(c.collectionId, [c])
  }
  // Due cards before new ones; due by recall, new by position.
  for (const list of chapters.values())
    list.sort((a, b) => Number(a.stage === 'new') - Number(b.stage === 'new') || (a.stage === 'new' ? byPosition(a, b) : byRecall(a, b)))
  const out: QueueCard[] = []
  while (out.length < cards.length) for (const list of chapters.values()) out.push(...list.splice(0, BLOCK_SIZE))
  return out
}
