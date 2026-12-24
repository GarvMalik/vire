/**
 * Deterministic, offline plain-English memory diagnostics and retention-workload projections (R8.4.1).
 * Pure: no database access, no randomness, no clock reads.
 */
import { simulateLoad, type SimulatedCard } from './simulate'
import type { Track } from '../shared/card'

export type DiagnosticKind =
  | 'overload'
  | 'weak_cluster'
  | 'retention_cliff'
  | 'leech_drag'
  | 'calibration_drift'
  | 'steady'

export type DiagnosticAction =
  | { label: string; to: '/settings'; search: { tab: 'study' | 'memory' } }
  | { label: string; to: '/review'; search: { collection: string; mode: 'cram'; preset: 'shakiest' } }
  | { label: string; to: '/leeches' }
  | { label: string; to: '/' }

export type MemoryDiagnostic = {
  id: DiagnosticKind
  title: string
  body: string
  action: DiagnosticAction
}

export type DiagnosticInput = {
  /** Non-rolled-back reviews in the active scope. */
  reviews: number
  /** Reviews completed in the last 14 study days. */
  recent14dReviews: number
  /** New cards introduced in the last 14 study days. */
  recent14dNew: number
  /** Combined daily new-card cap (Finnish + Decks). */
  dailyNewLimit: number
  /** Review cards overdue before today. */
  overdueCount: number
  /** Usual daily review load over the last 14 days. */
  usualDailyLoad: number
  /** Saved desired retention (0.75 to 0.96). */
  desiredRetention: number
  /** Whether personal FSRS weights are active. */
  hasPersonalWeights: boolean
  /** Whether the optimiser currently offers a personal weight fit. */
  optimiserOffered: boolean
  /** Share of non-slip Hard ratings among recent review-state reviews (0 to 1), or null if fewer than 20 exist. */
  hardShare: number | null
  /** Actual minus predicted recall when calibration has enough reviews, else null. */
  calibrationDelta: number | null
  /** Weakest collections in the last 90 days, ordered by lapses desc. */
  weakest: readonly { collectionId: string; title: string; lapses: number; reviews: number }[]
  /** Active leech summary. */
  leeches: { count: number; lapses: number }
  /** Total review-state lapses in the last 90 days across all cards. */
  recentLapsesTotal: number
}

/**
 * Picks at most ONE calm, actionable diagnostic strip for /memory in strict R8.4.1 priority order:
 * 1. Daily New-Card Overload
 * 2. Cross-Chapter Grammar Failure Cluster
 * 3. Retention-Workload Cliff
 * 4. Leech Drag Concentration
 * 5. Hard-Button / Optimization Calibration Drift
 * 6. Calm Steady State
 *
 * Returns null before the learner has completed any reviews in the active scope.
 */
export function diagnoseMemory(input: DiagnosticInput): MemoryDiagnostic | null {
  if (input.reviews <= 0) return null

  // 1. Daily New-Card Overload
  const overloadThreshold = Math.max(25, Math.round(input.usualDailyLoad * 2))
  if (input.overdueCount >= overloadThreshold && input.dailyNewLimit > 5 && input.recent14dNew > 0) {
    return {
      id: 'overload',
      title: 'Daily new cards are outpacing reviews',
      body: `${input.overdueCount} cards are overdue while your daily limit allows ${input.dailyNewLimit} new cards a day. Lowering new cards for a week lets the backlog clear without changing your schedule.`,
      action: { label: 'Adjust daily new cards', to: '/settings', search: { tab: 'study' } },
    }
  }

  // 2. Cross-Chapter Grammar Failure Cluster
  const topWeak = input.weakest[0]
  if (topWeak && topWeak.lapses >= 4 && topWeak.lapses / Math.max(1, topWeak.reviews) >= 0.25) {
    const pct = Math.round((topWeak.lapses / Math.max(1, topWeak.reviews)) * 100)
    return {
      id: 'weak_cluster',
      title: `Lapses cluster in ${topWeak.title}`,
      body: `${topWeak.lapses} of ${topWeak.reviews} recent reviews (${pct}%) lapsed in ${topWeak.title}. A short unscheduled drill on its shakiest cards helps isolate the rule before it returns in Today.`,
      action: {
        label: 'Practise weak cards',
        to: '/review',
        search: { collection: topWeak.collectionId, mode: 'cram', preset: 'shakiest' },
      },
    }
  }

  // 3. Retention-Workload Cliff
  const avgDailyReviews = input.recent14dReviews / 14
  if (input.desiredRetention >= 0.93 && (avgDailyReviews >= 35 || (input.desiredRetention >= 0.94 && input.reviews >= 30))) {
    const pct = Math.round(input.desiredRetention * 100)
    return {
      id: 'retention_cliff',
      title: `Target retention (${pct}%) carries a steep review load`,
      body: `Above 92%, each extra percentage point of target recall sharply shortens intervals. Compare 85%, 90%, 93% and 95% in Memory settings to see the daily time trade-off.`,
      action: { label: 'Compare retention targets', to: '/settings', search: { tab: 'memory' } },
    }
  }

  // 4. Leech Drag Concentration
  const leechShare = input.recentLapsesTotal > 0 ? input.leeches.lapses / input.recentLapsesTotal : 0
  if (input.leeches.count >= 3 || (input.leeches.count >= 1 && input.leeches.lapses >= 4 && leechShare >= 0.3)) {
    const shareText = input.recentLapsesTotal > 0 ? ` (${Math.round(leechShare * 100)}% of recent lapses)` : ''
    return {
      id: 'leech_drag',
      title: 'A small set of cards is driving repeat misses',
      body: `${input.leeches.count} ${input.leeches.count === 1 ? 'card is' : 'cards are'} flagged as slipping${shareText}. Adding a personal cue, cooling them off for 7 days, or suspending them frees up review energy.`,
      action: { label: 'Triage slipping cards', to: '/leeches' },
    }
  }

  // 5. Hard-Button / Optimization Calibration Drift
  if (input.optimiserOffered) {
    return {
      id: 'calibration_drift',
      title: 'Personal memory weights are ready to check',
      body: 'You have enough multi-day review history to fit FSRS-7 weights to your own recall pattern and check whether they improve prediction accuracy.',
      action: { label: 'Review memory settings', to: '/settings', search: { tab: 'memory' } },
    }
  }
  if (input.hardShare !== null && input.hardShare >= 0.35) {
    const pct = Math.round(input.hardShare * 100)
    return {
      id: 'calibration_drift',
      title: 'Hard is used on a large share of reviews',
      body: `${pct}% of recent review-state grades were Hard. Reserve Again for forgotten cards and Hard for recalled cards that took real effort so intervals stay calibrated.`,
      action: { label: 'Review memory settings', to: '/settings', search: { tab: 'memory' } },
    }
  }
  if (input.calibrationDelta !== null && Math.abs(input.calibrationDelta) >= 0.08) {
    const direction = input.calibrationDelta < 0 ? 'below' : 'above'
    const points = Math.round(Math.abs(input.calibrationDelta) * 100)
    return {
      id: 'calibration_drift',
      title: `Recall is tracking ${points} points ${direction} prediction`,
      body: `Measured recall differs from the scheduler's prediction. Checking your target retention or personal weights in Memory settings keeps intervals realistic.`,
      action: { label: 'Review memory settings', to: '/settings', search: { tab: 'memory' } },
    }
  }

  // 6. Calm Steady State
  return {
    id: 'steady',
    title: 'Memory pace looks steady',
    body: 'Reviews, lapses and retention are in balance right now. Keep following Today at your usual pace.',
    action: { label: 'Back to Today', to: '/' },
  }
}

export const WORKLOAD_TARGETS = [0.85, 0.9, 0.93, 0.95] as const
export const MAX_DURATION_CLIP_MS = 60_000
export const DEFAULT_MEDIAN_DURATION_MS = 12_000

/** Computes median review duration in milliseconds, clipping outliers above 60 seconds (R8.4.1). */
export function clippedMedianDurationMs(durationsMs: readonly number[]): number {
  const valid = durationsMs
    .filter((d) => Number.isFinite(d) && d > 0)
    .map((d) => Math.min(d, MAX_DURATION_CLIP_MS))
    .sort((a, b) => a - b)
  if (valid.length === 0) return DEFAULT_MEDIAN_DURATION_MS
  const mid = Math.floor(valid.length / 2)
  return valid.length % 2 === 1 ? (valid[mid] as number) : Math.round(((valid[mid - 1] as number) + (valid[mid] as number)) / 2)
}

export type RetentionWorkloadRow = {
  retention: number
  averageReviews: number
  estimatedMinutes: number
}

export type RetentionTableInput = {
  cards: readonly SimulatedCard[]
  newPerDay: Record<Track, number>
  newIntroducedToday: Record<Track, number>
  usualDailyLoad: number
  maximumIntervalDays: number
  weights: readonly number[] | null
  now: number
  seed: number
  medianDurationMs: number
}

/** Local Retention vs. Workload preview across 85%, 90%, 93%, and 95% targets (R8.4.1). */
export function buildRetentionWorkloadTable(input: RetentionTableInput): RetentionWorkloadRow[] {
  const secPerReview = Math.min(MAX_DURATION_CLIP_MS, Math.max(1000, input.medianDurationMs)) / 1000
  return WORKLOAD_TARGETS.map((retention) => {
    const days = simulateLoad({
      cards: input.cards,
      newPerDay: input.newPerDay,
      newIntroducedToday: input.newIntroducedToday,
      usualDailyLoad: input.usualDailyLoad,
      desiredRetention: retention,
      maximumIntervalDays: input.maximumIntervalDays,
      weights: input.weights,
      now: input.now,
      seed: input.seed,
    })
    const averageReviews = Math.round((days.reduce((s, n) => s + n, 0) / days.length) * 10) / 10
    const estimatedMinutes = Math.round(((averageReviews * secPerReview) / 60) * 10) / 10
    return { retention, averageReviews, estimatedMinutes }
  })
}
