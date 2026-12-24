/** Queue building, architecture.md section 4 steps 1 to 5 (REQ-004, REQ-005, REQ-024). Pure. */
import type { Track } from '../shared/card'
import type { StudyDay } from '../shared/day'
import type { Stage } from '../shared/scheduling'
import { isDue, studyDayStart } from './due'

export const BLOCK_SIZE = 8
export const DEFAULT_A1_NEW_BLOCK_SIZE = 4
export const DEFAULT_LANGUAGE_MICRO_BLOCK_SIZE = 7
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
  /** Optional CEFR level of the card's primary chapter, used for A1 initial encoding blocks (REQ-6206). */
  cefr?: string | null
  /** Optional pack frequency tier (1, 2, or 3) so Tier 1 cards are introduced before Tier 2 and Tier 3 (R7.5.1). */
  tier?: number | null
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
  /** Configurable calm language micro-block size for settled due reviews (5..10, default 7; REQ-6205). */
  languageMicroBlockSize?: number
  /** Configurable initial encoding block size for new A1 cards (3..5, default 4; REQ-6206). */
  a1NewBlockSize?: number
  /** Opt-in round-robin new card selection across started collections per track (R7.5.1). */
  mixNewPacks?: boolean
}

export type Queue = {
  ids: string[]
  due: Record<Track, number>
  fresh: Record<Track, number>
  newHeldBack: boolean
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const byRecall = (a: QueueCard, b: QueueCard) => a.retrievability - b.retrievability || a.dueAt - b.dueAt || byText(a.id, b.id)
const tierRank = (c: QueueCard) => (typeof c.tier === 'number' ? c.tier : 99)
const byPosition = (a: QueueCard, b: QueueCard) =>
  a.collectionPosition - b.collectionPosition || tierRank(a) - tierRank(b) || a.notePosition - b.notePosition || byText(a.id, b.id)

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
  const candidates = input.cards.filter((c) => c.stage === 'new' && !graded.has(c.noteId)).sort(byPosition)
  if (input.mixNewPacks) {
    // R7.5.1: take new cards round-robin across started collections within each track, preserving tier order inside each.
    // The round goes on from pack to pack over the days: the number of cards begun so far says whose turn it is.
    // Starting at the first pack every day would leave out the packs after the daily limit for good.
    for (const track of ['fi', 'en'] as const) {
      const buckets = new Map<string, QueueCard[]>()
      for (const c of candidates) {
        if (c.track !== track) continue
        const list = buckets.get(c.collectionId)
        if (list) list.push(c)
        else buckets.set(c.collectionId, [c])
      }
      const packs = [...buckets.values()]
      const turn = packs.length === 0 ? 0 : input.cards.filter((c) => c.track === track && c.stage !== 'new').length % packs.length
      const queues = [...packs.slice(turn), ...packs.slice(0, turn)]
      let progressed = true
      while (room[track] > 0 && progressed) {
        progressed = false
        for (const list of queues) {
          if (room[track] === 0) break
          let next = list.shift()
          while (next && taken.has(next.noteId)) next = list.shift()
          if (!next) continue
          taken.add(next.noteId)
          room[track] -= 1
          fresh.push(next)
          progressed = true
        }
      }
    }
  } else {
    for (const c of candidates) {
      if (room[c.track] === 0 || taken.has(c.noteId)) continue
      taken.add(c.noteId)
      room[c.track] -= 1
      fresh.push(c)
    }
  }

  // Step 5: acquisition and new cards first, in chapter blocks (tighter 3-5 blocks for new A1);
  // then settled cards, interleaved within each language and served in calm language micro-blocks (REQ-6205, REQ-6206).
  const learning = [...due.filter((c) => c.stage === 'acquisition'), ...fresh]
  const settled = due.filter((c) => c.stage === 'settled')
  const a1Block = clamp(input.a1NewBlockSize ?? DEFAULT_A1_NEW_BLOCK_SIZE, 3, 5)
  const microBlock = clamp(input.languageMicroBlockSize ?? DEFAULT_LANGUAGE_MICRO_BLOCK_SIZE, 5, 10)
  const orderedSettled = orderSettled(settled, microBlock)
  const count = (cards: QueueCard[]) => ({
    fi: cards.filter((c) => c.track === 'fi').length,
    en: cards.filter((c) => c.track === 'en').length,
  })
  return { ids: [...blocks(learning, a1Block), ...orderedSettled].map((c) => c.id), due: count(due), fresh: count(fresh), newHeldBack }
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)))

const isA1New = (card: QueueCard): boolean => card.stage === 'new' && typeof card.cefr === 'string' && card.cefr.startsWith('A1')

/**
 * Blocks of up to 8 from one chapter (or 3-5 for newly introduced A1 cards, REQ-6206).
 * Chapters take turns, so two blocks of one chapter do not merge needlessly.
 */
function blocks(cards: QueueCard[], a1NewBlockSize: number): QueueCard[] {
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
  while (out.length < cards.length) {
    for (const list of chapters.values()) {
      const head = list[0]
      if (!head) continue
      const limit = isA1New(head) ? a1NewBlockSize : BLOCK_SIZE
      out.push(...list.splice(0, limit))
    }
  }
  return out
}

/**
 * REQ-6205 (B5): intra-language constrained interleaving for settled due cards.
 * Preserves urgency (lowest retrievability first) while forbidding consecutive cards from the same
 * chapter whenever mathematically feasible (and always when >= 2 chapters remain unless one dominates).
 */
function interleaveTrack(cards: QueueCard[]): QueueCard[] {
  if (cards.length <= 1) return cards
  const buckets = new Map<string, QueueCard[]>()
  for (const c of cards) {
    const list = buckets.get(c.collectionId)
    if (list) list.push(c)
    else buckets.set(c.collectionId, [c])
  }
  for (const list of buckets.values()) list.sort(byRecall)
  if (buckets.size === 1) return [...buckets.values()][0] ?? []

  const out: QueueCard[] = []
  let last: string | null = null
  let remaining = cards.length
  while (remaining > 0) {
    const active: [string, QueueCard[]][] = []
    for (const entry of buckets) if (entry[1].length > 0) active.push(entry)

    const eligible = active.filter(([id]) => id !== last)
    const pool = eligible.length > 0 ? eligible : active

    // Pigeonhole guard: if one chapter holds more than half of the remaining cards, pick it now
    // so it is never forced into consecutive duplicates at the tail.
    const dominant = pool.filter(([, list]) => list.length * 2 > remaining)
    const candidates = dominant.length > 0 ? dominant : pool
    candidates.sort((a, b) => {
      if (dominant.length > 0 && b[1].length !== a[1].length) return b[1].length - a[1].length
      return byRecall(a[1][0] as QueueCard, b[1][0] as QueueCard)
    })

    const [chosenId, chosenList] = candidates[0] as [string, QueueCard[]]
    out.push(chosenList.shift() as QueueCard)
    last = chosenId
    remaining -= 1
  }
  return out
}

/**
 * REQ-6205: interleave chapters inside each language, then alternate Finnish and English in calm
 * micro-blocks (default 7 cards) instead of jarring per-card language switching.
 */
function orderSettled(settled: QueueCard[], microBlockSize: number): QueueCard[] {
  const fi = interleaveTrack(settled.filter((c) => c.track === 'fi'))
  const en = interleaveTrack(settled.filter((c) => c.track === 'en'))
  if (fi.length === 0) return en
  if (en.length === 0) return fi

  const [first, second] = byRecall(fi[0] as QueueCard, en[0] as QueueCard) <= 0 ? [fi, en] : [en, fi]
  const out: QueueCard[] = []
  let i = 0
  let j = 0
  while (i < first.length || j < second.length) {
    if (i < first.length) {
      const end = Math.min(first.length, i + microBlockSize)
      for (; i < end; i++) out.push(first[i] as QueueCard)
    }
    if (j < second.length) {
      const end = Math.min(second.length, j + microBlockSize)
      for (; j < end; j++) out.push(second[j] as QueueCard)
    }
  }
  return out
}
