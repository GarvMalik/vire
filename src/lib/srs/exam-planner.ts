/**
 * Calm Exam-Date Readiness Planner (R8.4.4).
 * Pure: computes a steady new-card pace with a 14-day pre-exam consolidation buffer
 * and projects exam-day recall using the FSRS-7 forgetting curve.
 */
import { DAY_MS, studyDayOf } from '../shared/day'
import type { ExamPlan } from '../shared/scheduling'
import { memoryModel } from './scheduler'

export const CONSOLIDATION_BUFFER_DAYS = 14
export const EXAM_RECALL_THRESHOLD = 0.85

export type ExamCard = {
  cardId: string
  collectionId: string
  state: 0 | 1 | 2 | 3
  stability: number
  stabilityFast: number
  difficulty: number
  lastReviewAt: number | null
}

export type ExamReadiness = {
  label: string
  date: string
  scope: ExamPlan['scope']
  daysRemaining: number
  inFinalWindow: boolean
  unstartedCount: number
  studiedCount: number
  /** Daily new cards needed to finish unseen items before the 14-day pre-exam consolidation buffer. */
  dailyNewPace: number
  /** Projected mean recall on exam day across studied cards in scope (0 to 1), or null if none studied. */
  projectedRecall: number | null
  /** Studied cards projected below 85% recall on exam day. */
  below85Count: number
  /** Collection with the most cards projected below 85% recall, for a calm final-window Cram drill. */
  weakestCollectionId: string | null
}

/** Parses YYYY-MM-DD as UTC midday so timezone offsets never shift the calendar date by a day. */
export function parseExamDateMs(date: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const ms = Date.UTC(y, mo - 1, d, 12, 0, 0)
  const check = new Date(ms)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null
  return ms
}

export function planExamReadiness(
  plan: ExamPlan,
  cards: readonly ExamCard[],
  weights: readonly number[] | null,
  now: number,
): ExamReadiness | null {
  const examMs = parseExamDateMs(plan.date)
  // Once the day is over there is nothing left to plan.
  if (examMs === null || plan.date < studyDayOf(now)) return null

  const daysRemaining = Math.max(0, Math.ceil((examMs - now) / DAY_MS))
  const inFinalWindow = daysRemaining <= CONSOLIDATION_BUFFER_DAYS
  const learningDays = Math.max(1, daysRemaining - CONSOLIDATION_BUFFER_DAYS)

  let unstartedCount = 0
  let studiedCount = 0
  let recallSum = 0
  let below85Count = 0
  const weakByCollection = new Map<string, number>()
  const model = memoryModel(weights)

  for (const card of cards) {
    if (card.state === 0) {
      unstartedCount++
      continue
    }
    studiedCount++
    const anchor = card.lastReviewAt ?? now
    const elapsedToExam = Math.max(0, (examMs - anchor) / DAY_MS)
    const r = model.recall(
      { stability: card.stability, stabilityFast: card.stabilityFast, difficulty: card.difficulty },
      elapsedToExam,
    )
    recallSum += r
    if (r < EXAM_RECALL_THRESHOLD) {
      below85Count++
      if (card.collectionId) {
        weakByCollection.set(card.collectionId, (weakByCollection.get(card.collectionId) ?? 0) + 1)
      }
    }
  }

  let weakestCollectionId: string | null = null
  let weakestCount = 0
  for (const [collectionId, count] of weakByCollection.entries()) {
    if (count > weakestCount || (count === weakestCount && weakestCollectionId !== null && collectionId < weakestCollectionId)) {
      weakestCount = count
      weakestCollectionId = collectionId
    }
  }

  const dailyNewPace = unstartedCount === 0 ? 0 : Math.ceil(unstartedCount / learningDays)
  const projectedRecall = studiedCount === 0 ? null : recallSum / studiedCount

  return {
    label: plan.label,
    date: plan.date,
    scope: plan.scope,
    daysRemaining,
    inFinalWindow,
    unstartedCount,
    studiedCount,
    dailyNewPace,
    projectedRecall,
    below85Count,
    weakestCollectionId,
  }
}
