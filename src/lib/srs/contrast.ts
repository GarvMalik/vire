/** Contrast drills: which sets can start, and the order of a drill (REQ-005). Pure. */
import type { Stage } from '../shared/scheduling'

/** Chapters of a set that must each have this many settled cards before its first drill. */
export const CONTRAST_CHAPTERS = 2
export const CHAPTER_MIN_SETTLED = 3
export const DRILL_MIN = 6
export const DRILL_MAX = 20

export type DrillCard = {
  id: string
  noteId: string
  /** The member of the set the card comes from: a chapter or deck. */
  chapterId: string
  stage: Stage
  due: boolean
  retrievability: number
}

export type DrillInput = {
  /** Every card of the set that is neither suspended nor deleted. A card in two chapters is listed under each, first chapter first. */
  cards: readonly DrillCard[]
  /** Notes with a card graded this study day. */
  gradedNotes: ReadonlySet<string>
  /** A drill of this set has been started before, so the settled condition of the chapters no longer applies. */
  started: boolean
}

const byUrgency = (a: DrillCard, b: DrillCard): number =>
  Number(b.due) - Number(a.due) || a.retrievability - b.retrievability || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** The card ids of the drill in order, or null if it cannot start now. */
export function drillFor(input: DrillInput): string[] | null {
  const settled = input.cards.filter((c) => c.stage === 'settled')
  if (!input.started) {
    const perChapter = new Map<string, Set<string>>()
    for (const c of settled) perChapter.set(c.chapterId, (perChapter.get(c.chapterId) ?? new Set()).add(c.id))
    const ready = [...perChapter.values()].filter((ids) => ids.size >= CHAPTER_MIN_SETTLED).length
    if (ready < CONTRAST_CHAPTERS) return null
  }

  // One card for each note, the most urgent one, under the first chapter it was listed in.
  const chapterOf = new Map<string, string>()
  for (const c of settled) if (!chapterOf.has(c.noteId)) chapterOf.set(c.noteId, c.chapterId)
  const taken = new Set<string>()
  const candidates = settled
    .filter((c) => !input.gradedNotes.has(c.noteId) && chapterOf.get(c.noteId) === c.chapterId)
    .sort(byUrgency)
    .filter((c) => {
      if (taken.has(c.noteId)) return false
      taken.add(c.noteId)
      return true
    })
  if (candidates.length < DRILL_MIN) return null
  // A first drill that could only show one chapter would contrast nothing.
  if (!input.started && new Set(candidates.map((c) => c.chapterId)).size < CONTRAST_CHAPTERS) return null
  return interleave(longest(candidates)).map((c) => c.id)
}

/** Exact count of cards `drillFor` would return (`null` if it cannot start now), in O(N) without sorting. */
export function drillCountFor(input: {
  cards: readonly Pick<DrillCard, 'id' | 'noteId' | 'chapterId' | 'stage'>[]
  gradedNotes: ReadonlySet<string>
  started: boolean
}): number | null {
  const perChapter = input.started ? null : new Map<string, Set<string>>()
  const chapterOf = new Map<string, string>()
  for (const c of input.cards) {
    if (c.stage !== 'settled') continue
    if (perChapter) {
      let ids = perChapter.get(c.chapterId)
      if (!ids) {
        ids = new Set()
        perChapter.set(c.chapterId, ids)
      }
      ids.add(c.id)
    }
    if (!chapterOf.has(c.noteId)) chapterOf.set(c.noteId, c.chapterId)
  }
  if (perChapter) {
    let ready = 0
    for (const ids of perChapter.values()) if (ids.size >= CHAPTER_MIN_SETTLED) ready++
    if (ready < CONTRAST_CHAPTERS) return null
  }
  let count = 0
  const chapters = input.started ? null : new Set<string>()
  for (const [noteId, chapterId] of chapterOf) {
    if (input.gradedNotes.has(noteId)) continue
    count++
    if (chapters) chapters.add(chapterId)
  }
  if (count < DRILL_MIN) return null
  if (chapters && chapters.size < CONTRAST_CHAPTERS) return null
  return Math.min(count, DRILL_MAX)
}

/** Up to `DRILL_MAX`, most urgent first, but a few from every chapter, so that one backlog cannot fill the drill. */
function longest(sorted: readonly DrillCard[]): DrillCard[] {
  const count = new Map<string, number>()
  const reserved = new Set<DrillCard>()
  for (const c of sorted) {
    const n = count.get(c.chapterId) ?? 0
    if (n < CHAPTER_MIN_SETTLED && reserved.size < DRILL_MAX) reserved.add(c)
    count.set(c.chapterId, n + 1)
  }
  let room = DRILL_MAX - reserved.size
  return sorted.filter((c) => reserved.has(c) || room-- > 0)
}

/**
 * The most urgent card from another chapter than the last one. A chapter with more than half of what
 * is left goes first, so that no two in a row share one whenever that is possible at all.
 */
function interleave(sorted: readonly DrillCard[]): DrillCard[] {
  const left = [...sorted]
  const out: DrillCard[] = []
  while (left.length > 0) {
    const last = out.at(-1)?.chapterId
    const count = new Map<string, number>()
    for (const c of left) count.set(c.chapterId, (count.get(c.chapterId) ?? 0) + 1)
    const forced = [...count].find(([chapter, n]) => chapter !== last && n * 2 > left.length)?.[0]
    let at = left.findIndex((c) => (forced === undefined ? c.chapterId !== last : c.chapterId === forced))
    if (at < 0) at = 0
    out.push(...left.splice(at, 1))
  }
  return out
}
