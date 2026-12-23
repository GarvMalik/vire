/** Which card comes next in a running session, and how long the work takes. Pure. */

import { LEARN_AHEAD_MS } from '../shared/scheduling'

export const DEFAULT_SECONDS_PER_CARD = 20

export type Candidate = { id: string; noteId: string }
export type Pending = Candidate & { dueAt: number }

export type SessionPool = {
  /** What is left of the session's queue, in order. No card in it has been graded this study day. */
  queue: readonly Candidate[]
  /**
   * Cards in their (re)learning steps that are not in `queue`, not buried, and due no later than
   * `LEARN_AHEAD_MS` from now.
   */
  learning: readonly Pending[]
  /** The card an undo brought back. */
  pinned: Candidate | null
}

/** A learning step that has fallen due, else the queue, else a learning card up to 10 minutes early. */
export function nextCard(pool: SessionPool, now: number): Candidate | null {
  if (pool.pinned) return pool.pinned
  const learning = [...pool.learning].sort((a, b) => a.dueAt - b.dueAt || (a.id < b.id ? -1 : 1))
  const first = learning[0]
  if (first && first.dueAt <= now) return first
  return pool.queue[0] ?? (first && first.dueAt <= now + LEARN_AHEAD_MS ? first : null)
}

export function progress(pool: SessionPool, now: number): { current: Candidate | null; upcoming: Candidate | null; remaining: number; returning: number } {
  const current = nextCard(pool, now)
  const other = (c: Candidate) => c.noteId !== current?.noteId
  const upcoming = current ? nextCard({ queue: pool.queue.filter(other), learning: pool.learning.filter(other), pinned: null }, now) : null
  const waiting = new Set([...pool.queue, ...(pool.pinned ? [pool.pinned] : [])].map((c) => c.noteId))
  const returning = new Set(pool.learning.map((c) => c.noteId).filter((id) => !waiting.has(id))).size
  return { current, upcoming, remaining: waiting.size + returning, returning }
}

/** From the median of the user's recent answer times, or 20 seconds a card before there are any. */
export function estimateMinutes(cards: number, recentDurationsMs: readonly number[]): number {
  const sorted = [...recentDurationsMs].sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  const seconds = median === undefined ? DEFAULT_SECONDS_PER_CARD : Math.min(120, Math.max(2, median / 1000))
  return Math.ceil((cards * seconds) / 60)
}
