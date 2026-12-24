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
  /** Study day (YYYY-MM-DD) when a buried/snoozed card returns to scheduled study (R8.2.4). */
  buriedUntilDay?: StudyDay | null
  /** Number of prior scheduled reviews on this card (R8.2b.2). */
  reps?: number
  /** Timestamp when the card's note was introduced, or null if unseen (R8.2b.2). */
  introducedAt?: number | null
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
  /** Group unseen new items into 3-4 card Teach -> Test -> Mix micro-waves (R8.2b.2). */
  introduceBeforeTest?: boolean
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

/** True while a quick-buried card is snoozed past the current 04:00 study day (R8.2.4). */
export const isSnoozed = (card: { buriedUntilDay?: StudyDay | null }, studyDay: StudyDay): boolean =>
  typeof card.buriedUntilDay === 'string' && card.buriedUntilDay > studyDay

export function buildQueue(input: QueueInput): Queue {
  const graded = gradedNotes(input.gradedToday)
  const activeCards = input.cards.filter((c) => !isSnoozed(c, input.studyDay))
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
    activeCards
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
  const candidates = activeCards.filter((c) => c.stage === 'new' && !graded.has(c.noteId)).sort(byPosition)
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
  const ordered = [...blocks(learning, a1Block), ...orderedSettled]
  const final = input.introduceBeforeTest ? interleaveByLanguage(ordered, input.studyDay, microBlock) : ordered
  const count = (cards: QueueCard[]) => ({
    fi: cards.filter((c) => c.track === 'fi').length,
    en: cards.filter((c) => c.track === 'en').length,
  })
  return { ids: final.map((c) => c.id), due: count(due), fresh: count(fresh), newHeldBack }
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

export type ScopedQueueInput = {
  /** Cards belonging to the target chapter or pack (non-deleted, non-suspended). */
  cards: readonly QueueCard[]
  gradedToday: readonly { cardId: string; noteId: string }[]
  /** Per-session new-card cap, independent of Today's already-spent global new cap (R8.2.2). */
  maxNew: number
  now: number
  studyDay: StudyDay
  a1NewBlockSize?: number
  introduceBeforeTest?: boolean
}

export type ScopedQueue = {
  ids: string[]
  due: number
  fresh: number
}

/**
 * Lane A (R8.2.2): builds a scheduled FSRS queue for a single chapter or pack.
 * Excludes snoozed/buried cards, keeps one card per note (honoring sibling burying),
 * and introduces up to `maxNew` new cards in Tier 1 -> 2 -> 3 and note-position order.
 */
export function buildScopedQueue(input: ScopedQueueInput): ScopedQueue {
  const graded = gradedNotes(input.gradedToday)
  const done = new Set(input.gradedToday.map((g) => g.cardId))
  const active = input.cards.filter((c) => !isSnoozed(c, input.studyDay))
  const taken = new Set<string>()
  const onePerNote = (cards: QueueCard[]) =>
    cards.filter((c) => {
      if (taken.has(c.noteId)) return false
      taken.add(c.noteId)
      return true
    })

  const due = onePerNote(
    active
      .filter((c) => isDue(c, input.now, input.studyDay) && !(c.state === 2 && done.has(c.id)) && !isBuried(c, graded))
      .sort(byRecall),
  )

  const fresh: QueueCard[] = []
  let room = Math.max(0, Math.floor(input.maxNew))
  const candidates = active.filter((c) => c.stage === 'new' && !graded.has(c.noteId)).sort(byPosition)
  for (const c of candidates) {
    if (room === 0 || taken.has(c.noteId)) continue
    taken.add(c.noteId)
    room -= 1
    fresh.push(c)
  }

  const learning = [...due.filter((c) => c.stage === 'acquisition'), ...fresh]
  const settled = due.filter((c) => c.stage === 'settled').sort(byRecall)
  const a1Block = clamp(input.a1NewBlockSize ?? DEFAULT_A1_NEW_BLOCK_SIZE, 3, 5)
  const ordered = [...blocks(learning, a1Block), ...settled]
  const final = input.introduceBeforeTest ? interleaveWaves({ ordered, studyDay: input.studyDay }) : ordered
  return {
    ids: final.map((c) => c.id),
    due: due.length,
    fresh: fresh.length,
  }
}

/**
 * Splits `total` unseen items into rhythmic micro-waves of 3 to 4 items (R8.2b.2):
 * - 1..4 -> [total]
 * - 5 -> [3, 2]
 * - 6 -> [3, 3], 7 -> [4, 3], 8 -> [4, 4], 9 -> [3, 3, 3], 10 -> [4, 3, 3]
 */
export function waveSizes(total: number): number[] {
  if (total <= 0) return []
  if (total <= 4) return [total]
  if (total <= 9 && total % 3 === 0) return Array.from({ length: total / 3 }, () => 3)
  const waves = Math.ceil(total / 4)
  const base = Math.floor(total / waves)
  const extra = total % waves
  return Array.from({ length: waves }, (_, i) => base + (i < extra ? 1 : 0))
}

function hashSeed(text: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h || 1
}

/** Deterministic Fisher-Yates shuffle seeded from text (zero Math.random, 100% pure). */
function deterministicShuffle<T>(items: readonly T[], seedText: string): T[] {
  const out = [...items]
  let s = hashSeed(seedText)
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    const j = s % (i + 1)
    const tmp = out[i]
    const swap = out[j]
    if (tmp !== undefined && swap !== undefined) {
      out[i] = swap
      out[j] = tmp
    }
  }
  return out
}

const isUnseenCard = (c: QueueCard): boolean => c.state === 0 && (c.reps ?? 0) === 0 && c.introducedAt === null

/**
 * Splits unseen cards into rhythmic 3-4 card waves while respecting contiguous chapter/pack blocks
 * (preserving REQ-6206 A1 encoding blocks while splitting larger blocks into 3-4 item micro-waves).
 */
function partitionUnseenWaves(unseen: readonly QueueCard[]): QueueCard[][] {
  const waves: QueueCard[][] = []
  let i = 0
  while (i < unseen.length) {
    const col = unseen[i]?.collectionId
    let end = i + 1
    while (end < unseen.length && unseen[end]?.collectionId === col) end++
    const run = unseen.slice(i, end)
    let offset = 0
    for (const size of waveSizes(run.length)) {
      waves.push(run.slice(offset, offset + size))
      offset += size
    }
    i = end
  }
  return waves
}

/** One wave with the most due cards that can stand between its cards, so a block this long never divides a wave. */
const WAVE_SPAN = 8

/**
 * The waves of each language, in turns of one language of up to `block` cards (REQ-6205). Mixing the waves over the
 * whole queue would put a due English card between every two new Finnish ones. A turn always holds whole waves: the
 * next wave of the other language would otherwise be asked before it is taught.
 */
function interleaveByLanguage(ordered: readonly QueueCard[], studyDay: StudyDay, block: number): QueueCard[] {
  const longest = Math.max(WAVE_SPAN, block)
  const tracks = [...new Set(ordered.map((c) => c.track))]
  if (tracks.length < 2 || !ordered.some(isUnseenCard)) return interleaveWaves({ ordered, studyDay })
  const turns = tracks.map((track) => {
    const out: QueueCard[][] = []
    for (const segment of waveSegments({ ordered: ordered.filter((c) => c.track === track), studyDay })) {
      let rest = segment
      while (rest.length > 0) {
        // No tail of one or two cards where that can be helped.
        const size = rest.length <= Math.max(longest, 10) ? rest.length : rest.length < longest + 3 ? Math.max(WAVE_SPAN, rest.length - 3) : longest
        const part = rest.slice(0, size)
        const last = out.at(-1)
        if (last && last.length + part.length <= longest) last.push(...part)
        else out.push([...part])
        rest = rest.slice(size)
      }
    }
    return out
  })
  const queue: QueueCard[] = []
  for (let i = 0; turns.some((list) => i < list.length); i++) for (const list of turns) queue.push(...(list[i] ?? []))
  return queue
}

/**
 * Pure wave interleaver (R8.2b.2): partitions unseen new cards (`state = 0, reps = 0, introducedAt = null`)
 * into micro-waves of 3 to 4, deterministically shuffles each wave's retrieval order (keeping item 0
 * first for maximum spacing from the last-taught item and shuffling the remaining items), and interleaves
 * due review cards proportionally across waves.
 */
export function interleaveWaves(input: { ordered: readonly QueueCard[]; studyDay: StudyDay }): QueueCard[] {
  return waveSegments(input).flat()
}

/** Each wave with the due cards mixed into it. */
function waveSegments(input: { ordered: readonly QueueCard[]; studyDay: StudyDay }): QueueCard[][] {
  const unseen = input.ordered.filter(isUnseenCard)
  if (unseen.length === 0) return [[...input.ordered]]
  const existing = input.ordered.filter((c) => !isUnseenCard(c))
  const waves = partitionUnseenWaves(unseen)

  const segments: QueueCard[][] = []
  let eIdx = 0
  for (let w = 0; w < waves.length; w++) {
    const waveNew = waves[w] ?? []
    if (waveNew.length === 0) continue
    const out: QueueCard[] = []
    segments.push(out)

    // Keep waveNew[0] first (longest lag after teaching the wave) and deterministically shuffle the rest.
    let shuffled: QueueCard[]
    if (waveNew.length <= 2) {
      shuffled = [...waveNew]
    } else {
      const head = waveNew[0]
      const tail = waveNew.slice(1)
      let mixedTail = deterministicShuffle(tail, `wave:${w}:${waveNew.map((c) => c.id).join(',')}`)
      if (mixedTail.every((c, idx) => c.id === tail[idx]?.id)) {
        const firstTail = mixedTail[0]
        if (firstTail) mixedTail = [...mixedTail.slice(1), firstTail]
      }
      shuffled = head ? [head, ...mixedTail] : mixedTail
    }

    // Proportional slice of due/already-introduced cards mixed into this wave.
    const remainingWaves = waves.length - w
    const remainingExisting = existing.length - eIdx
    const dueCount = w === waves.length - 1 ? remainingExisting : Math.floor(remainingExisting / remainingWaves)
    const waveDue = existing.slice(eIdx, eIdx + dueCount)
    eIdx += dueCount

    if (waveDue.length === 0) {
      out.push(...shuffled)
      continue
    }

    // Interleave shuffled new items with due cards across the wave.
    let a = 0
    let b = 0
    const step = waveDue.length >= shuffled.length ? 'due' : 'new'
    while (a < shuffled.length || b < waveDue.length) {
      if (step === 'due') {
        const dueCard = waveDue[b]
        if (dueCard) {
          out.push(dueCard)
          b++
        }
        const freshCard = shuffled[a]
        if (freshCard) {
          out.push(freshCard)
          a++
        }
      } else {
        const freshCard = shuffled[a]
        if (freshCard) {
          out.push(freshCard)
          a++
        }
        const dueCard = waveDue[b]
        if (dueCard) {
          out.push(dueCard)
          b++
        }
      }
    }
  }
  return segments
}

export type WaveCardMeta = {
  id: string
  state: number
  reps: number
  introducedAt: number | null
  firstReviewedInSession: boolean
  collectionPosition: number
  tier: number | null
  notePosition: number
}

export type WaveTeachStep = {
  cardId: string
  waveIndex: number
  waveTotal: number
}

/**
 * Pure active-wave resolver (R8.2b.2): derives the active micro-wave from the immutable `sessionQueue`
 * and live note introduction state, returning the next Teach card in Tier/position order or null when
 * the active wave's items have all been introduced and are ready for retrieval testing.
 */
export function nextWaveTeach(input: {
  sessionQueue: readonly string[]
  liveIds: ReadonlySet<string>
  meta: ReadonlyMap<string, WaveCardMeta>
  sessionStartedAt: number
}): WaveTeachStep | null {
  // Identify all cards in this session's queue that entered this session as unseen new items.
  const waveNewIds: string[] = []
  for (const id of input.sessionQueue) {
    const m = input.meta.get(id)
    if (!m) continue
    const isUnintroducedNow = m.state === 0 && m.reps === 0 && m.introducedAt === null
    const introducedThisSession =
      m.introducedAt !== null && (m.introducedAt >= input.sessionStartedAt || m.firstReviewedInSession) && (m.state === 0 || m.firstReviewedInSession)
    if (isUnintroducedNow || introducedThisSession) waveNewIds.push(id)
  }
  if (waveNewIds.length === 0) return null

  const waves: string[][] = []
  let i = 0
  while (i < waveNewIds.length) {
    const colPos = input.meta.get(waveNewIds[i] ?? '')?.collectionPosition
    let end = i + 1
    while (end < waveNewIds.length && input.meta.get(waveNewIds[end] ?? '')?.collectionPosition === colPos) end++
    const run = waveNewIds.slice(i, end)
    let offset = 0
    for (const size of waveSizes(run.length)) {
      waves.push(run.slice(offset, offset + size))
      offset += size
    }
    i = end
  }

  for (const wave of waves) {
    // Find the first wave that still has at least one ungraded card remaining in the live queue.
    const liveInWave = wave.filter((id) => input.liveIds.has(id))
    if (liveInWave.length === 0) continue

    const unintroduced = liveInWave.filter((id) => input.meta.get(id)?.introducedAt === null)
    if (unintroduced.length === 0) return null

    // Teach unintroduced items in natural Tier -> chapter -> note position order.
    unintroduced.sort((a, b) => {
      const ma = input.meta.get(a)
      const mb = input.meta.get(b)
      if (!ma || !mb) return byText(a, b)
      return (
        ma.collectionPosition - mb.collectionPosition ||
        (ma.tier ?? 99) - (mb.tier ?? 99) ||
        ma.notePosition - mb.notePosition ||
        byText(a, b)
      )
    })

    // Wave total counts all items in this wave that are still live or already introduced during this wave.
    const activeWaveCount = wave.filter((id) => input.liveIds.has(id) || input.meta.get(id)?.introducedAt !== null).length
    const waveIndex = activeWaveCount - unintroduced.length + 1
    const firstId = unintroduced[0]
    if (!firstId) return null
    return {
      cardId: firstId,
      waveIndex,
      waveTotal: activeWaveCount,
    }
  }
  return null
}

export type CramCard = {
  id: string
  noteId: string
  state: number
  s90: number
  tier: number | null
  notePosition: number
  place: number
  recentLapse: boolean
}

export type CramQueueInput = {
  cards: readonly CramCard[]
  preset: 'all' | 'shakiest' | 'recent_lapses'
}

/**
 * Lane B (R8.2.3): builds an ephemeral non-FSRS cram/preview queue for a collection or section.
 * - `all`: every active card in tier -> note position -> place order.
 * - `shakiest`: studied cards in ascending S90 order (lowest stability first); falls back to all if unstudied.
 * - `recent_lapses`: cards with active-epoch lapses/misses in the last 14 days, ascending S90 first.
 */
export function buildCramQueue(input: CramQueueInput): string[] {
  const byOrder = (a: CramCard, b: CramCard) =>
    (a.tier ?? 99) - (b.tier ?? 99) || a.notePosition - b.notePosition || a.place - b.place || byText(a.id, b.id)
  const byShaky = (a: CramCard, b: CramCard) => a.s90 - b.s90 || byOrder(a, b)

  if (input.preset === 'recent_lapses') {
    return [...input.cards].filter((c) => c.recentLapse).sort(byShaky).map((c) => c.id)
  }
  if (input.preset === 'shakiest') {
    const studied = input.cards.filter((c) => c.state !== 0)
    const pool = studied.length > 0 ? studied : input.cards
    return [...pool].sort(byShaky).map((c) => c.id)
  }
  return [...input.cards].sort(byOrder).map((c) => c.id)
}
