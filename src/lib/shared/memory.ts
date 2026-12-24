/** The Memory view: statistics, desired retention, personal weights and leeches (REQ-003, 008, 013). */
import { z } from 'zod'
import type { Track } from './card'
import type { StudyDay } from './day'
import type { MemoryDiagnostic, RetentionWorkloadRow } from '../srs/diagnostics'
import type { ExamReadiness } from '../srs/exam-planner'
export type { MemoryDiagnostic, RetentionWorkloadRow, ExamReadiness }
import type { LeechView, Reformulation, ReformulateInput, SuggestInput, SuspendedList, SuspendInput } from './remediation'
import type { Result } from './result'

export type RetentionWorkloadTable = {
  medianSeconds: number
  rows: RetentionWorkloadRow[]
}

export type MemoryStats = {
  /** Reviews that are not rolled back. */
  reviews: number
  /** First reviews of a study day on cards in the review state. Empty, with `needed` above 0, until there are enough. */
  calibration: { needed: number; predicted: number; actual: number; bins: { predicted: number; actual: number; count: number }[] }
  /** Cards seen at least once, by days to 90% recall. `to` is null in the last bin. */
  s90: { from: number; to: number | null; fi: number; en: number }[]
  /** Starts today, 30 days. Reviews already scheduled, without new cards. Today includes what is overdue. */
  forecast: { day: StudyDay; count: number }[]
  /** Collections with the most lapses in the last 90 days, at most 8. `setId`: a contrast set that can be practised now. */
  weakest: { collectionId: string; kind: 'chapter' | 'deck'; title: string; track: Track; lapses: number; reviews: number; setId: string | null }[]
  /** Study epoch summary for the Memory view (REQ-6304). */
  epoch?: { id: number; count: number; lifetimeReviews: number; scope: 'current' | 'all' }
  /** At most one deterministic plain-English diagnostic strip (R8.4.1). */
  diagnostic?: MemoryDiagnostic | null
  /** Optional calm exam-date readiness projection (R8.4.4). */
  examReadiness?: ExamReadiness | null
  /** Count of non-leech active cards with misses >= 4 (R8.4.2). */
  semiLeeches?: number
}

export const MemoryStatsInput = z.object({ scope: z.enum(['current', 'all']).default('current') }).optional()

export const SimulateInput = z.object({ desiredRetention: z.number().min(0.75).max(0.96) })
export type LoadSimulation = {
  desiredRetention: number
  /** Reviews on each of the next 90 days, with new cards at the user's limits. */
  days: number[]
  average: number
  /** The same for the retention that is saved now. */
  currentAverage: number
  /** Days until the fourth review of a card always graded Good, or null without personal weights. */
  typicalInterval: number | null
}

export type Fit = { logLoss: number; rmse: number }
export type WeightSetView = { id: string; createdAt: number; active: boolean; before: Fit | null; after: Fit | null }
export type Optimiser = {
  /** Reviews that can be used, as REQ-013 defines them. */
  usable: number
  /** A fit is offered now. */
  offered: boolean
  /** The number of usable reviews at which one is offered next. */
  nextAt: number
  /** Newest first. The defaults are not in the list: they are active when no set is. */
  sets: WeightSetView[]
}
export type FitReport = {
  fitId: string
  trainedOn: number
  measuredOn: number
  current: Fit
  fitted: Fit
  /** Better on both measures, on reviews that were not used for fitting. */
  recommended: boolean
}

const id = z.uuid()
export const AcceptFitInput = z.object({ fitId: id, moveDueDates: z.boolean() })
/** Null goes back to the weights that come with the app. */
export const UseWeightsInput = z.object({ id: id.nullable(), moveDueDates: z.boolean() })

export interface MemoryApi {
  getMemoryStats(): Promise<Result<MemoryStats>>
  getLifetimeMemoryStats(): Promise<Result<MemoryStats>>
  simulateLoad(args: { data: z.input<typeof SimulateInput> }): Promise<Result<LoadSimulation>>
  /** Local retention vs. workload comparison across 85%, 90%, 93%, and 95% (R8.4.1). */
  getRetentionTable(): Promise<Result<RetentionWorkloadTable>>
  /** Works out every due date again with the saved retention. Only when the user asks. */
  moveDueDates(): Promise<Result<{ moved: number }>>
  getOptimiser(): Promise<Result<Optimiser>>
  /** Fits and measures. Saves nothing that is used until it is accepted. */
  fitWeights(): Promise<Result<FitReport>>
  acceptFit(args: { data: z.input<typeof AcceptFitInput> }): Promise<Result<Optimiser>>
  useWeights(args: { data: z.input<typeof UseWeightsInput> }): Promise<Result<Optimiser>>
  listLeeches(): Promise<Result<LeechView[]>>
  /** Count of active non-leech cards with misses >= 4 (R8.4.2). */
  getSemiLeechCount(): Promise<Result<{ count: number }>>
  reformulate(args: { data: ReformulateInput }): Promise<Result<null>>
  /** A draft to edit. `unavailable` without a key. */
  suggestReformulation(args: { data: z.input<typeof SuggestInput> }): Promise<Result<Reformulation>>
  listSuspended(): Promise<Result<SuspendedList>>
  setSuspended(args: { data: z.input<typeof SuspendInput> }): Promise<Result<null>>
}
