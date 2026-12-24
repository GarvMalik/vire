/**
 * The database side of `MemoryApi` (src/lib/shared/memory.ts), without the leech operations:
 * statistics, the load simulation, moving due dates, and personal weights (REQ-003, REQ-013).
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now), used or not */
import { eq, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { z } from 'zod'
import { buildRetentionWorkloadTable, clippedMedianDurationMs, diagnoseMemory } from '../lib/srs/diagnostics'
import { planExamReadiness, type ExamCard } from '../lib/srs/exam-planner'
import { DEFAULT_OPTIMISER_TIMEZONE, isBetter, MIN_USABLE, offer, trainingSet, type TrainingReview } from '../lib/srs/optimise'
import { createScheduler, DEFAULT_WEIGHTS, pick, WEIGHT_COUNT, type Scheduler } from '../lib/srs/scheduler'
import { simulateLoad as simulate, typicalInterval } from '../lib/srs/simulate'
import { summarise } from '../lib/srs/stage'
import { calibration, forecast, s90Histogram, type Outcome } from '../lib/srs/stats'
import type { Track } from '../lib/shared/card'
import { DAY_MS, studyDayOf } from '../lib/shared/day'
import { studyDayStart } from '../lib/srs/due'
import {
  AcceptFitInput,
  SimulateInput,
  UseWeightsInput,
  type Fit,
  type FitReport,
  type LoadSimulation,
  type MemoryStats,
  type Optimiser,
  type RetentionWorkloadTable,
} from '../lib/shared/memory'
import { fail, ok, type Result } from '../lib/shared/result'
import { DEFAULT_SETTINGS, Grade, type SchedulerState } from '../lib/shared/scheduling'
import { readJson, Weights, writeJson } from './json.server'
import type { Db } from './open.server'
import { runFit, type FitJob, type FitResult } from './optimise-worker.server'
import * as repo from './repo.server'
import * as t from './schema'
import { badInput, guard as guardFor, schedulerFor } from './service.server'
import { availableContrasts } from './study-service.server'

const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => guardFor('memory service', work)

const MODEL = 'FSRS-7'
const LAPSE_DAYS = 90
const WEAKEST = 8
const USUAL_LOAD_DAYS = 14
const SEED = 20_261_223

/** What is kept in `weight_sets.metrics_before` and `metrics_after`. */
export const Metrics = z.object({ logLoss: z.number(), rmse: z.number(), usable: z.number().int().min(0).optional() })
export const StoredWeights = z.array(z.number()).length(WEIGHT_COUNT)

// ---- statistics ----

async function calibrationOutcomes(conn: repo.Conn, epochId: number | null): Promise<Outcome[]> {
  // The first review of each card on each study day, if the card was in the review state then.
  type Row = Pick<SchedulerState, 'state' | 'stability' | 'stabilityFast' | 'difficulty' | 'lastReviewAt'> & {
    rating: number
    slip: number
    reviewedAt: number
    weightsId: string | null
  }
  const epochFilter = epochId === null ? sql`` : sql`AND epoch_id = ${epochId}`
  const rows = await repo.packed<Row>(
    conn,
    sql`SELECT json_group_array(json_array(state, stability, stability_fast, difficulty, last_review_at, rating, slip, reviewed_at, weights_id)) AS rows
        FROM review_logs
        WHERE rowid IN (SELECT min(rowid) FROM review_logs WHERE rolled_back_at IS NULL ${epochFilter} GROUP BY card_id, study_day)
          AND state = 2`,
    ['state', 'stability', 'stabilityFast', 'difficulty', 'lastReviewAt', 'rating', 'slip', 'reviewedAt', 'weightsId'],
  )
  // Recall as it was predicted then: from the log's own before-state and the weights in force at the time.
  const schedulers = new Map<string | null, Scheduler>()
  for (const id of new Set(rows.map((r) => r.weightsId))) {
    const set = id === null ? undefined : await conn.select().from(t.weightSets).where(eq(t.weightSets.id, id)).get()
    schedulers.set(id, await createScheduler({ ...DEFAULT_SETTINGS, weights: set ? readJson(Weights, set.weights) : null }))
  }
  return rows.map((r) => {
    const before: SchedulerState = { ...r, scheduleStatus: 'review', dueAt: 0, reps: 0, lapses: 0, scheduledDays: 0, learningStep: 0 }
    return {
      predicted: (schedulers.get(r.weightsId) as Scheduler).retrievability(before, r.reviewedAt),
      // A slip is not a successful recall.
      success: r.rating > 1 && !r.slip,
    }
  })
}

async function weakestCollections(conn: repo.Conn, now: number, epochId: number | null): Promise<MemoryStats['weakest']> {
  const epochFilter = epochId === null ? sql`` : sql`AND l.epoch_id = ${epochId}`
  const rows = await conn.all<{ collectionId: string; kind: 'chapter' | 'deck'; title: string; track: Track; lapses: number; reviews: number }>(sql`
    SELECT col.id AS collectionId, col.kind, col.title, col.track,
           sum(l.state = 2 AND l.rating = 1) AS lapses, count(*) AS reviews
    FROM review_logs l
    JOIN cards c ON c.id = l.card_id
    JOIN collection_notes cn ON cn.note_id = c.note_id
    JOIN collections col ON col.id = cn.collection_id
    WHERE l.rolled_back_at IS NULL ${epochFilter} AND l.reviewed_at > ${now - LAPSE_DAYS * DAY_MS}
    GROUP BY col.id
    HAVING sum(l.state = 2 AND l.rating = 1) > 0
    ORDER BY lapses DESC, reviews, col.title, col.id
    LIMIT ${WEAKEST}
  `)
  // The same drills as Today offers, so that a link from here never leads to one that cannot start.
  const offers = rows.length > 0 ? await availableContrasts(conn, now) : []
  return rows.map((r) => ({ ...r, setId: offers.find((o) => o.chapterIds.includes(r.collectionId))?.setId ?? null }))
}

export function getMemoryStats(db: Db, input: unknown, now: number): Promise<Result<MemoryStats>> {
  return guard(async () => {
    const scope: 'current' | 'all' =
      typeof input === 'object' && input !== null && (input as { scope?: unknown }).scope === 'all' ? 'all' : 'current'
    const conn = db.orm
    const { scheduler } = await schedulerFor(conn)
    const activeEpoch = await repo.activeEpochId(conn)
    const epochFilter = scope === 'all' ? null : activeEpoch
    const cards = await repo.packed<Pick<SchedulerState, 'state' | 'stability' | 'stabilityFast' | 'difficulty' | 'dueAt'> & { track: Track }>(
      conn,
      sql`SELECT json_group_array(json_array(n.track, c.state, c.stability, c.stability_fast, c.difficulty, c.due_at)) AS rows
          FROM cards c JOIN notes n ON n.id = c.note_id
          WHERE c.state <> 0 AND c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${repo.studied}`,
      ['track', 'state', 'stability', 'stabilityFast', 'difficulty', 'dueAt'],
    )
    const rest = { scheduleStatus: 'review', lastReviewAt: null, reps: 0, lapses: 0, scheduledDays: 0, learningStep: 0 }
    const count =
      epochFilter === null
        ? await conn.get<{ n: number }>(sql`SELECT count(*) AS n FROM review_logs WHERE rolled_back_at IS NULL`)
        : await conn.get<{ n: number }>(sql`SELECT count(*) AS n FROM review_logs WHERE rolled_back_at IS NULL AND epoch_id = ${epochFilter}`)
    const lifetime = await conn.get<{ n: number }>(sql`SELECT count(*) AS n FROM review_logs WHERE rolled_back_at IS NULL`)
    const epochCount = await conn.get<{ n: number }>(sql`SELECT count(*) AS n FROM study_epochs`)
    const cal = calibration(await calibrationOutcomes(conn, epochFilter))
    const weak = await weakestCollections(conn, now, epochFilter)
    const reviewsCount = count?.n ?? 0

    // R8.4.1 deterministic plain-English diagnostics (active scope)
    const settings = await repo.readSettings(conn)
    const activeW = await repo.activeWeights(conn)
    const day = studyDayOf(now)
    const todayStart = studyDayStart(day)
    const epochCond = epochFilter === null ? sql`` : sql`AND epoch_id = ${epochFilter}`
    const since14 = now - 14 * DAY_MS
    const since90 = now - LAPSE_DAYS * DAY_MS
    const recent14 = await conn.get<{ total: number; fresh: number }>(sql`
      SELECT count(*) AS total, coalesce(sum(state = 0), 0) AS fresh
      FROM review_logs WHERE rolled_back_at IS NULL ${epochCond} AND reviewed_at > ${since14}
    `)
    const recentRatings = await conn.get<{ reviewTotal: number; hardCount: number; lapses90: number }>(sql`
      SELECT coalesce(sum(state = 2), 0) AS reviewTotal,
             coalesce(sum(state = 2 AND rating = 2 AND slip = 0), 0) AS hardCount,
             coalesce(sum(state = 2 AND rating = 1), 0) AS lapses90
      FROM review_logs WHERE rolled_back_at IS NULL ${epochCond} AND reviewed_at > ${since90}
    `)
    const leechSummary = await conn.get<{ count: number; lapses: number }>(sql`
      SELECT count(*) AS count, coalesce(sum(lapses), 0) AS lapses
      FROM cards c JOIN notes n ON n.id = c.note_id
      WHERE c.leech_at IS NOT NULL AND c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL
    `)
    const semiLeechRow = await conn.get<{ n: number }>(sql`
      SELECT count(*) AS n
      FROM cards c JOIN notes n ON n.id = c.note_id
      WHERE c.leech_at IS NULL AND c.misses >= 4 AND c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL
    `)
    const overdueCount = cards.filter((c) => c.state === 2 && c.dueAt < todayStart).length
    const usualDailyLoad = await repo.usualDailyLoad(conn, studyDayOf(since14), day)
    const opt = await optimiserView(conn)
    const hardShare =
      recentRatings && recentRatings.reviewTotal >= 20 ? recentRatings.hardCount / recentRatings.reviewTotal : null
    const diagnostic = diagnoseMemory({
      reviews: reviewsCount,
      recent14dReviews: recent14?.total ?? 0,
      recent14dNew: recent14?.fresh ?? 0,
      dailyNewLimit: settings.newPerDay.fi + settings.newPerDay.en,
      overdueCount,
      usualDailyLoad,
      desiredRetention: settings.desiredRetention,
      hasPersonalWeights: activeW !== null,
      optimiserOffered: opt.offered,
      hardShare,
      calibrationDelta: cal.needed === 0 ? cal.actual - cal.predicted : null,
      weakest: weak,
      leeches: { count: leechSummary?.count ?? 0, lapses: leechSummary?.lapses ?? 0 },
      recentLapsesTotal: recentRatings?.lapses90 ?? 0,
    })

    // R8.4.4 calm exam-date readiness planner (optional)
    let examReadiness = null
    if (settings.examPlan) {
      const scopeWhere =
        settings.examPlan.scope === 'all-fi'
          ? sql`n.track = 'fi'`
          : settings.examPlan.scope === 'a1-b1'
            ? sql`n.track = 'fi' AND (col.cefr IS NULL OR col.cefr IN ('A1.1', 'A1.2', 'A1.3', 'A2.1', 'A2.2', 'B1.1', 'B1.2'))`
            : sql`col.started_at IS NOT NULL`
      const examCards = await repo.packed<ExamCard>(
        conn,
        sql`SELECT json_group_array(json_array(c.id, col.id, c.state, c.stability, c.stability_fast, c.difficulty, c.last_review_at)) AS rows
            FROM cards c
            JOIN notes n ON n.id = c.note_id
            JOIN collection_notes cn ON cn.note_id = n.id
            JOIN collections col ON col.id = cn.collection_id
            WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${repo.studied} AND ${scopeWhere}`,
        ['cardId', 'collectionId', 'state', 'stability', 'stabilityFast', 'difficulty', 'lastReviewAt'],
      )
      // Deduplicate cards that belong to multiple collections
      const seenCards = new Set<string>()
      const uniqueExamCards: ExamCard[] = []
      for (const ec of examCards) {
        if (seenCards.has(ec.cardId)) continue
        seenCards.add(ec.cardId)
        uniqueExamCards.push(ec)
      }
      examReadiness = planExamReadiness(settings.examPlan, uniqueExamCards, activeW?.weights ?? null, now)
    }

    return ok({
      reviews: reviewsCount,
      calibration: cal,
      s90: s90Histogram(cards.map((c) => ({ track: c.track, s90: scheduler.s90({ ...rest, ...c }) }))),
      forecast: forecast(cards.map((c) => c.dueAt), now),
      weakest: weak,
      epoch: { id: activeEpoch, count: epochCount?.n ?? 1, lifetimeReviews: lifetime?.n ?? 0, scope },
      diagnostic,
      examReadiness,
      semiLeeches: semiLeechRow?.n ?? 0,
    })
  })
}

// ---- load ----

export function simulateLoad(db: Db, input: z.input<typeof SimulateInput>, now: number): Promise<Result<LoadSimulation>> {
  return guard(async () => {
    const parsed = SimulateInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { desiredRetention } = parsed.data
    const conn = db.orm
    const settings = await repo.readSettings(conn)
    const weights = (await repo.activeWeights(conn))?.weights ?? null
    const cards = await repo.lightCards(conn)
    // New cards in the order the queue would bring them.
    cards.sort((a, b) => a.collectionPosition - b.collectionPosition || a.notePosition - b.notePosition || (a.id < b.id ? -1 : 1))
    const day = studyDayOf(now)
    const base = {
      cards,
      newPerDay: settings.newPerDay,
      newIntroducedToday: await repo.newIntroducedOn(conn, day),
      usualDailyLoad: await repo.usualDailyLoad(conn, studyDayOf(now - USUAL_LOAD_DAYS * DAY_MS), day),
      maximumIntervalDays: settings.maximumIntervalDays,
      weights,
      now,
      seed: SEED,
    }
    const mean = (days: number[]) => days.reduce((sum, n) => sum + n, 0) / days.length
    const days = simulate({ ...base, desiredRetention })
    const current = desiredRetention === settings.desiredRetention ? days : simulate({ ...base, desiredRetention: settings.desiredRetention })
    return ok({
      desiredRetention,
      days,
      average: mean(days),
      currentAverage: mean(current),
      typicalInterval: typicalInterval(desiredRetention, settings.maximumIntervalDays, weights),
    })
  })
}

/** Local retention vs. workload comparison across 85%, 90%, 93%, and 95% targets (R8.4.1). */
export function getRetentionTable(db: Db, _input: unknown, now: number): Promise<Result<RetentionWorkloadTable>> {
  return guard(async () => {
    const conn = db.orm
    const settings = await repo.readSettings(conn)
    const weights = (await repo.activeWeights(conn))?.weights ?? null
    const cards = await repo.lightCards(conn)
    cards.sort((a, b) => a.collectionPosition - b.collectionPosition || a.notePosition - b.notePosition || (a.id < b.id ? -1 : 1))
    const day = studyDayOf(now)
    const activeEpoch = await repo.activeEpochId(conn)
    const durations = await repo.packed<{ durationMs: number }>(
      conn,
      sql`SELECT json_group_array(json_array(duration_ms)) AS rows
          FROM review_logs WHERE rolled_back_at IS NULL AND epoch_id = ${activeEpoch} AND duration_ms > 0`,
      ['durationMs'],
    )
    const medianDurationMs = clippedMedianDurationMs(durations.map((d) => d.durationMs))
    const rows = buildRetentionWorkloadTable({
      cards,
      newPerDay: settings.newPerDay,
      newIntroducedToday: await repo.newIntroducedOn(conn, day),
      usualDailyLoad: await repo.usualDailyLoad(conn, studyDayOf(now - USUAL_LOAD_DAYS * DAY_MS), day),
      maximumIntervalDays: settings.maximumIntervalDays,
      weights,
      now,
      seed: SEED,
      medianDurationMs,
    })
    return ok({ medianSeconds: Math.round(medianDurationMs / 1000), rows })
  })
}

// ---- replaying the history ----

/**
 * Works out every reviewed card, or those in `only`, again from its log without the rolled-back rows, with the weights and
 * settings that are saved now. Due dates stay where they are unless `moveDueDates`. Call inside one
 * transaction: what it reads then includes every grade saved before it, and none can land meanwhile.
 */
export async function replayCards(conn: repo.Conn, moveDueDates: boolean, only?: readonly string[]): Promise<number> {
  const { scheduler } = await schedulerFor(conn)
  const epochId = await repo.activeEpochId(conn)
  const chosen = only === undefined ? sql`` : sql`AND l.card_id IN (SELECT value FROM json_each(${JSON.stringify(only)}))`
  type Row = { cardId: string; rating: number; slip: number; reviewedAt: number; studyDay: string; dueAt: number }
  const rows = await repo.packed<Row>(
    conn,
    sql`SELECT json_group_array(json_array(l.card_id, l.rating, l.slip, l.reviewed_at, l.study_day, c.due_at) ORDER BY l.card_id, l.rowid) AS rows
        FROM review_logs l JOIN cards c ON c.id = l.card_id WHERE l.rolled_back_at IS NULL AND l.epoch_id = ${epochId} ${chosen}`,
    ['cardId', 'rating', 'slip', 'reviewedAt', 'studyDay', 'dueAt'],
  )
  // Where each card started in this epoch, read exactly, because it goes into what is written back.
  const firsts = await conn
    .select()
    .from(t.reviewLogs)
    .where(sql`${t.reviewLogs}.rowid IN (SELECT min(rowid) FROM review_logs WHERE rolled_back_at IS NULL AND epoch_id = ${epochId} GROUP BY card_id)`)
  const initial = new Map(firsts.map((l) => [l.cardId, pick(l as SchedulerState)]))

  let moved = 0
  for (let from = 0, to = 0; from < rows.length; from = to) {
    const { cardId, dueAt } = rows[from] as Row
    while (rows[to]?.cardId === cardId) to++
    const history = rows.slice(from, to).map((r) => ({ rating: Grade.parse(r.rating), slip: r.slip === 1, reviewedAt: r.reviewedAt, studyDay: r.studyDay }))
    const state = scheduler.replay(cardId, initial.get(cardId) as SchedulerState, history)
    const { dueAt: newDue, scheduledDays, ...memory } = state
    if (moveDueDates && newDue !== dueAt) moved++
    await conn
      .update(t.cards)
      .set({
        ...memory,
        ...(moveDueDates ? { dueAt: newDue, scheduledDays } : {}),
        ...summarise(history),
        // An open tab holds the old intervals, so its grade must be refused.
        version: sql`${t.cards.version} + 1`,
      })
      .where(eq(t.cards.id, cardId))
  }
  return moved
}

export function moveDueDates(db: Db, _input: unknown, now: number): Promise<Result<{ moved: number }>> {
  return guard(async () => {
    await db.backup({ kind: 'change', reason: 'due-dates' }, now)
    const moved = await db.write(now, () => db.orm.transaction((tx) => replayCards(tx, true)))
    return ok({ moved })
  })
}

// ---- personal weights ----

async function trainingReviews(conn: repo.Conn): Promise<TrainingReview[]> {
  const epochId = await repo.activeEpochId(conn)
  return repo.packed<TrainingReview>(
    conn,
    sql`SELECT json_group_array(json_array(card_id, rating, reviewed_at, study_day, state, epoch_id) ORDER BY card_id, rowid) AS rows
        FROM review_logs WHERE rolled_back_at IS NULL AND epoch_id = ${epochId}`,
    ['cardId', 'rating', 'reviewedAt', 'studyDay', 'state', 'epochId'],
  )
}

/** Usable reviews as REQ-013 defines them, scoped to the active epoch. */
async function usableReviews(conn: repo.Conn): Promise<number> {
  const epochId = await repo.activeEpochId(conn)
  const row = await conn.get<{ n: number }>(sql`
    SELECT coalesce(sum(n), 0) AS n FROM (
      SELECT count(*) AS n FROM review_logs WHERE rolled_back_at IS NULL AND epoch_id = ${epochId} GROUP BY card_id HAVING count(DISTINCT study_day) >= 2
    )
  `)
  return row?.n ?? 0
}

const storedMetrics = (text: string | null) => (text === null ? null : readJson(Metrics, text))
const fitOf = (metrics: z.infer<typeof Metrics> | null): Fit | null => metrics && { logLoss: metrics.logLoss, rmse: metrics.rmse }

async function optimiserView(conn: repo.Conn): Promise<Optimiser> {
  const usable = await usableReviews(conn)
  const rows = await conn.select().from(t.weightSets).where(eq(t.weightSets.model, MODEL)).orderBy(sql`${t.weightSets.createdAt} DESC`, sql`${t.weightSets.id} DESC`)
  const fittedAt = Math.max(0, ...rows.map((r) => storedMetrics(r.metricsAfter)?.usable ?? 0))
  return {
    usable,
    ...offer(usable, fittedAt),
    sets: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt,
      active: r.active,
      before: fitOf(storedMetrics(r.metricsBefore)),
      after: fitOf(storedMetrics(r.metricsAfter)),
    })),
  }
}

export function getOptimiser(db: Db, _input: unknown, _now: number): Promise<Result<Optimiser>> {
  return guard(async () => ok(await optimiserView(db.orm)))
}

const notFitted = () => fail('unavailable', 'The weights could not be fitted. The weights in use have not changed.')

/** Null if the optimiser failed or took too long. Its message holds an error's name only. */
async function fitted(job: FitJob): Promise<FitResult | null> {
  try {
    return await runFit(job)
  } catch (error) {
    console.error('memory service:', error instanceof Error ? error.message : 'the optimiser failed')
    return null
  }
}

/** Persisted in `settings` so an unaccepted fit survives a server restart (B9). */
const PENDING_FIT_KEY = 'pending_weight_fit'
const FitSchema = z.object({ logLoss: z.number(), rmse: z.number() })
const PendingFit = z.object({
  fitId: z.string(),
  trainedOn: z.number().int().min(0),
  measuredOn: z.number().int().min(0),
  current: FitSchema,
  fitted: FitSchema,
  recommended: z.boolean(),
})

async function readPendingFit(conn: repo.Conn): Promise<FitReport | null> {
  const row = await conn.select().from(t.settings).where(eq(t.settings.key, PENDING_FIT_KEY)).get()
  if (!row) return null
  const parsed = PendingFit.safeParse(JSON.parse(row.value))
  return parsed.success ? parsed.data : null
}

async function savePendingFit(conn: repo.Conn, report: FitReport): Promise<void> {
  const value = writeJson(PendingFit, report)
  await conn.insert(t.settings).values({ key: PENDING_FIT_KEY, value }).onConflictDoUpdate({ target: t.settings.key, set: { value } })
}

async function clearPendingFit(conn: repo.Conn): Promise<void> {
  await conn.delete(t.settings).where(eq(t.settings.key, PENDING_FIT_KEY))
}

export function fitWeights(db: Db, _input: unknown, now: number): Promise<Result<FitReport>> {
  return guard(async () => {
    const conn = db.orm
    const settings = await repo.readSettings(conn)
    const timeZone = settings.timezone || DEFAULT_OPTIMISER_TIMEZONE
    const set = trainingSet(await trainingReviews(conn), undefined, { timeZone })
    if (set.usable < MIN_USABLE)
      return fail('invalid', `Fitting needs ${MIN_USABLE} reviews of cards studied on two days or more. There are ${set.usable}.`)
    if (set.train.length === 0 || set.test.length === 0) return fail('invalid', 'There is not enough history to fit weights yet.')
    const current = (await repo.activeWeights(conn))?.weights ?? DEFAULT_WEIGHTS
    const result = await fitted({ cards: set.cards, train: set.train, test: set.test, current })
    if (!result?.current || !result.fitted) return notFitted()
    const report: FitReport = {
      fitId: uuidv7(),
      trainedOn: set.train.length / 2,
      measuredOn: set.test.length / 2,
      current: result.current,
      fitted: result.fitted,
      recommended: isBetter(result.fitted, result.current),
    }
    await db.write(now, () => savePendingFit(db.orm, report))
    return ok(report)
  })
}

/** Makes `id` the weights in use, or the defaults. Call inside one transaction. */
async function activate(conn: repo.Conn, id: string | null): Promise<void> {
  await conn.update(t.weightSets).set({ active: false }).where(eq(t.weightSets.model, MODEL))
  if (id !== null) await conn.update(t.weightSets).set({ active: true }).where(eq(t.weightSets.id, id))
}

export function acceptFit(db: Db, input: z.input<typeof AcceptFitInput>, now: number): Promise<Result<Optimiser>> {
  return guard(async () => {
    const parsed = AcceptFitInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { fitId, moveDueDates: move } = parsed.data
    const report = await readPendingFit(db.orm)
    if (!report || report.fitId !== fitId) return fail('not_found', 'That fit is no longer there. Fit again.')
    // Once more on everything. This takes a while, so it is done before anything is locked.
    const settings = await repo.readSettings(db.orm)
    const timeZone = settings.timezone || DEFAULT_OPTIMISER_TIMEZONE
    const set = trainingSet(await trainingReviews(db.orm), 0, { timeZone })
    const result = await fitted({ cards: set.cards, train: set.train, test: [], current: null })
    if (!result) return notFitted()
    const { weights } = result
    await db.backup({ kind: 'change', reason: 'weights' }, now)
    const saved = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        if ((await readPendingFit(tx))?.fitId !== fitId) return false
        const id = uuidv7()
        await tx.insert(t.weightSets).values({
          id,
          model: MODEL,
          weights: writeJson(StoredWeights, weights),
          metricsBefore: writeJson(Metrics, report.current),
          metricsAfter: writeJson(Metrics, { ...report.fitted, usable: set.usable }),
          active: false,
          createdAt: now,
        })
        await activate(tx, id)
        await replayCards(tx, move)
        await clearPendingFit(tx)
        return true
      }),
    )
    if (!saved) return fail('not_found', 'That fit is no longer there. Fit again.')
    return ok(await optimiserView(db.orm))
  })
}

export function useWeights(db: Db, input: z.input<typeof UseWeightsInput>, now: number): Promise<Result<Optimiser>> {
  return guard(async () => {
    const parsed = UseWeightsInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, moveDueDates: move } = parsed.data
    if (id !== null && !(await db.orm.select({ id: t.weightSets.id }).from(t.weightSets).where(eq(t.weightSets.id, id)).get()))
      return fail('not_found', 'Those weights are not there.')
    await db.backup({ kind: 'change', reason: 'weights' }, now)
    await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        await activate(tx, id)
        await replayCards(tx, move)
      }),
    )
    return ok(await optimiserView(db.orm))
  })
}
