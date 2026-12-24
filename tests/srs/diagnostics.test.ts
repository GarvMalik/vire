import { describe, expect, it } from 'vitest'
import { buildRetentionWorkloadTable, clippedMedianDurationMs, diagnoseMemory, type DiagnosticInput } from '~/lib/srs/diagnostics'

const BASE: DiagnosticInput = {
  reviews: 60,
  recent14dReviews: 140,
  recent14dNew: 50,
  dailyNewLimit: 15,
  overdueCount: 4,
  usualDailyLoad: 12,
  desiredRetention: 0.9,
  hasPersonalWeights: false,
  optimiserOffered: false,
  hardShare: 0.1,
  calibrationDelta: 0.01,
  weakest: [],
  leeches: { count: 0, lapses: 0 },
  recentLapsesTotal: 2,
}

describe('R8.4.1 diagnoseMemory priority order', () => {
  it('returns null when there are zero reviews in scope', () => {
    expect(diagnoseMemory({ ...BASE, reviews: 0 })).toBeNull()
  })

  it('prioritizes daily new-card overload above weak cluster and leech drag', () => {
    const diag = diagnoseMemory({
      ...BASE,
      overdueCount: 40,
      dailyNewLimit: 15,
      recent14dNew: 30,
      weakest: [{ collectionId: 'col-1', title: 'Partitive', lapses: 8, reviews: 12 }],
      leeches: { count: 4, lapses: 10 },
    })
    expect(diag?.id).toBe('overload')
    expect(diag?.action).toEqual({ label: 'Adjust daily new cards', to: '/settings', search: { tab: 'study' } })
  })

  it('surfaces weak grammar cluster when overload is absent', () => {
    const diag = diagnoseMemory({
      ...BASE,
      weakest: [{ collectionId: 'col-partitive', title: 'Verbs that take the partitive', lapses: 6, reviews: 16 }],
      leeches: { count: 4, lapses: 8 },
    })
    expect(diag?.id).toBe('weak_cluster')
    expect(diag?.action).toEqual({
      label: 'Practise weak cards',
      to: '/review',
      search: { collection: 'col-partitive', mode: 'cram', preset: 'shakiest' },
    })
  })

  it('surfaces retention-workload cliff when DR >= 0.93 under high load', () => {
    const diag = diagnoseMemory({
      ...BASE,
      desiredRetention: 0.94,
      recent14dReviews: 560,
      leeches: { count: 4, lapses: 8 },
    })
    expect(diag?.id).toBe('retention_cliff')
    expect(diag?.action).toEqual({ label: 'Compare retention targets', to: '/settings', search: { tab: 'memory' } })
  })

  it('surfaces leech drag when 3+ leeches or concentrated lapses exist', () => {
    const diag = diagnoseMemory({
      ...BASE,
      leeches: { count: 3, lapses: 9 },
      recentLapsesTotal: 15,
      optimiserOffered: true,
    })
    expect(diag?.id).toBe('leech_drag')
    expect(diag?.action).toEqual({ label: 'Triage slipping cards', to: '/leeches' })
  })

  it('surfaces calibration drift when optimiser is offered or Hard share is >= 35%', () => {
    const opt = diagnoseMemory({ ...BASE, optimiserOffered: true })
    expect(opt?.id).toBe('calibration_drift')
    const hard = diagnoseMemory({ ...BASE, hardShare: 0.42 })
    expect(hard?.id).toBe('calibration_drift')
    expect(hard?.body).toContain('42%')
  })

  it('returns calm steady state when everything is balanced', () => {
    const diag = diagnoseMemory(BASE)
    expect(diag?.id).toBe('steady')
    expect(diag?.action).toEqual({ label: 'Back to Today', to: '/' })
  })
})

describe('R8.4.1 clippedMedianDurationMs & retention workload table', () => {
  it('clips outliers above 60 seconds and computes median', () => {
    // 10s, 14s, 999s (clipped to 60s) -> median 14_000
    expect(clippedMedianDurationMs([10_000, 999_000, 14_000])).toBe(14_000)
    // All huge outliers clip to 60_000
    expect(clippedMedianDurationMs([120_000, 300_000])).toBe(60_000)
    // Empty falls back to 12s
    expect(clippedMedianDurationMs([])).toBe(12_000)
  })

  it('projects non-decreasing review load from 85% to 95% target retention', () => {
    const now = Date.UTC(2026, 6, 1, 10, 0, 0)
    const cards = Array.from({ length: 40 }, (_, i) => ({
      track: 'fi' as const,
      state: 2,
      stability: 8,
      stabilityFast: 8,
      difficulty: 5,
      dueAt: now + (i % 10) * 86_400_000,
      lastReviewAt: now - 3 * 86_400_000,
    }))
    const table = buildRetentionWorkloadTable({
      cards,
      newPerDay: { fi: 5, en: 0 },
      newIntroducedToday: { fi: 0, en: 0 },
      usualDailyLoad: 15,
      maximumIntervalDays: 365,
      weights: null,
      now,
      seed: 42,
      medianDurationMs: 15_000,
    })
    expect(table.map((r) => r.retention)).toEqual([0.85, 0.9, 0.93, 0.95])
    expect(table[3]!.averageReviews).toBeGreaterThanOrEqual(table[0]!.averageReviews)
    expect(table[3]!.estimatedMinutes).toBeGreaterThanOrEqual(table[0]!.estimatedMinutes)
  })
})
