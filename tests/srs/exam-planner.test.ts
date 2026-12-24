import { describe, expect, it } from 'vitest'
import { DAY_MS } from '~/lib/shared/day'
import { planExamReadiness, type ExamCard } from '~/lib/srs/exam-planner'

describe('R8.4.4 planExamReadiness', () => {
  const now = Date.UTC(2026, 4, 1, 12, 0, 0) // 2026-05-01

  it('computes steady daily new-card pace with 14-day pre-exam consolidation buffer', () => {
    // 44 days away -> 30 learning days before the 14-day buffer. 65 unstarted -> ceil(65 / 30) = 3/day.
    const cards: ExamCard[] = Array.from({ length: 65 }, (_, i) => ({
      cardId: `new-${i}`,
      collectionId: 'col-a',
      state: 0,
      stability: 0,
      stabilityFast: 0,
      difficulty: 0,
      lastReviewAt: null,
    }))
    const result = planExamReadiness({ date: '2026-06-14', scope: 'started', label: 'Suomi 3 exam' }, cards, null, now)
    expect(result).not.toBeNull()
    expect(result!.daysRemaining).toBe(44)
    expect(result!.inFinalWindow).toBe(false)
    expect(result!.dailyNewPace).toBe(3)
    expect(result!.projectedRecall).toBeNull()
    expect(result!.below85Count).toBe(0)
  })

  it('projects exam-day recall via FSRS-7 forgetting curve and identifies weakest collection below 85%', () => {
    const cards: ExamCard[] = [
      // Strong card: stability 90d, reviewed today -> > 90% recall in 10 days
      { cardId: 'strong-1', collectionId: 'col-strong', state: 2, stability: 90, stabilityFast: 90, difficulty: 4, lastReviewAt: now },
      // Weak cards: stability 2d, reviewed 4 days ago -> well below 85% in 10 days
      { cardId: 'weak-1', collectionId: 'col-weak', state: 2, stability: 2, stabilityFast: 2, difficulty: 7, lastReviewAt: now - 4 * DAY_MS },
      { cardId: 'weak-2', collectionId: 'col-weak', state: 2, stability: 2, stabilityFast: 2, difficulty: 7, lastReviewAt: now - 4 * DAY_MS },
    ]
    const result = planExamReadiness({ date: '2026-05-11', scope: 'all-fi', label: 'Final exam' }, cards, null, now)
    expect(result).not.toBeNull()
    expect(result!.daysRemaining).toBe(10)
    expect(result!.inFinalWindow).toBe(true)
    expect(result!.studiedCount).toBe(3)
    expect(result!.below85Count).toBe(2)
    expect(result!.weakestCollectionId).toBe('col-weak')
    expect(result!.projectedRecall).toBeGreaterThan(0)
    expect(result!.projectedRecall).toBeLessThan(0.85)
  })

  it('rejects invalid calendar dates cleanly', () => {
    expect(planExamReadiness({ date: '2026-02-30', scope: 'started', label: 'Bad date' }, [], null, now)).toBeNull()
  })
})
