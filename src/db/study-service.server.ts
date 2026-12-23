/**
 * The study operations behind `StudyApi` (src/lib/shared/study-api.ts). Each takes the database, the
 * input and the current time, and returns expected failures as values. Server functions wrap these.
 */
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import type { z } from 'zod'
import { availableAt, isDue } from '../lib/srs/due'
import type { Scheduler } from '../lib/srs/scheduler'
import { buildQueue, gradedNotes, isBuried, type Queue, type QueueCard } from '../lib/srs/queue'
import { estimateMinutes, progress, type SessionPool } from '../lib/srs/session'
import { stageOf } from '../lib/srs/stage'
import { DAY_MS, studyDayEnd, studyDayOf, type StudyDay } from '../lib/shared/day'
import { fail, ok, type Result } from '../lib/shared/result'
import { LEARN_AHEAD_MS, Settings } from '../lib/shared/scheduling'
import { EditCardInput, GradeInput, SessionInput, UndoInput, type SessionView, type StudyCard, type TodayView } from '../lib/shared/study'
import type { Db } from './open.server'
import * as repo from './repo.server'
import { badInput, guard as guardFor, schedulerFor } from './service.server'

/** A session with a grade in the last hour is still running when the study day turns over. */
const IDLE_MS = 3_600_000
const USUAL_LOAD_DAYS = 14

const toQueueCard = (c: repo.LightCard, scheduler: Scheduler, now: number): QueueCard => {
  const state = { ...c, scheduleStatus: '', reps: 0, lapses: 0, scheduledDays: 0, learningStep: 0 }
  return {
    id: c.id,
    noteId: c.noteId,
    track: c.track,
    stage: stageOf({ state: c.state, s90: scheduler.s90(state), successDays: c.successDays, firstRating: c.firstRating }),
    state: c.state,
    dueAt: c.dueAt,
    retrievability: scheduler.retrievability(state, now),
    collectionId: c.collectionId,
    collectionPosition: c.collectionPosition,
    notePosition: c.notePosition,
  }
}

async function queueFor(conn: repo.Conn, cards: readonly QueueCard[], day: StudyDay, settings: Settings, now: number): Promise<Queue> {
  const since = studyDayOf(now - USUAL_LOAD_DAYS * DAY_MS)
  return buildQueue({
    cards,
    gradedToday: await repo.gradedOn(conn, day),
    newIntroducedToday: await repo.newIntroducedOn(conn, day),
    newPerDay: settings.newPerDay,
    usualDailyLoad: await repo.usualDailyLoad(conn, since, day),
    now,
    studyDay: day,
  })
}

/** What the session still holds: its queue, the learning steps coming due, and an undone card. */
async function poolFor(conn: repo.Conn, session: Pick<repo.SessionRow, 'studyDay' | 'queue' | 'pinnedCardId'>, now: number): Promise<SessionPool> {
  const graded = await repo.gradedOn(conn, session.studyDay)
  const today = new Set(graded.map((g) => g.cardId))
  const notes = gradedNotes(graded)
  // A card graded today comes back through its learning steps, not through the queue.
  const queue = (await repo.liveQueue(conn, session.queue, now, session.studyDay)).filter((c) => !today.has(c.id) && !notes.has(c.noteId))
  const queued = new Set(queue.map((c) => c.id))
  const learning = (await repo.learningCards(conn, now + LEARN_AHEAD_MS)).filter((c) => !queued.has(c.id) && !isBuried(c, notes))
  let pinned: SessionPool['pinned'] = null
  if (session.pinnedCardId) {
    const card = await repo.getCard(conn, session.pinnedCardId)
    if (card && card.deletedAt === null && card.suspendedAt === null && card.noteDeletedAt === null && !isBuried(card, notes))
      pinned = { id: card.id, noteId: card.noteId }
  }
  return { queue, learning, pinned }
}

async function studyCard(conn: repo.Conn, scheduler: Scheduler, cardId: string, now: number): Promise<StudyCard> {
  const content = await repo.cardContent(conn, cardId)
  if (!content) throw new Error('Card disappeared while it was being loaded.')
  const { row } = content
  const card = repo.toCard(row)
  const next = scheduler.preview(card, now)
  return {
    id: row.id,
    noteId: row.noteId,
    version: row.version,
    mode: row.mode,
    track: content.track,
    collection: content.collection,
    stage: stageOf({ state: row.state, s90: scheduler.s90(card), successDays: row.successDays, firstRating: row.firstRating }),
    prompt: content.prompt,
    answer: content.answer,
    intervals: { 1: next[1].dueAt - now, 2: next[2].dueAt - now, 3: next[3].dueAt - now, 4: next[4].dueAt - now },
  }
}

async function view(conn: LibSQLDatabase, session: repo.SessionRow, now: number): Promise<SessionView> {
  const { scheduler } = await schedulerFor(conn)
  const pool = await poolFor(conn, session, now)
  const { current, upcoming, remaining, returning } = progress(pool, now)
  const done = await repo.reviewsInSession(conn, session.id)
  return {
    sessionId: session.id,
    studyDay: session.studyDay,
    current: current && (await studyCard(conn, scheduler, current.id, now)),
    upcoming: upcoming && (await studyCard(conn, scheduler, upcoming.id, now)),
    done,
    remaining,
    returning,
    lastAttemptId: (await repo.latestSessionLog(conn, session.id))?.attemptId ?? null,
    nextDueAt: current ? null : ((await repo.learningCards(conn))[0]?.dueAt ?? null),
  }
}

const isStale = (s: repo.SessionRow, now: number): boolean => s.studyDay !== studyDayOf(now) && now - s.lastActiveAt > IDLE_MS
const noSession = () => fail('not_found', 'That session does not exist.')
const closedSession = () => fail('session_closed', 'That session has ended. Start a new one.')
const changedCard = () => fail('stale_card', 'This card has changed since it was shown. It has been reloaded.')
const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => guardFor('study service', work)

/**
 * What a review started now would hold. Today and `startSession` both go by this, so that they agree:
 * today's open session if it still has a card to show, else a new queue.
 */
async function reviewNow(conn: repo.Conn, cards: readonly QueueCard[], day: StudyDay, settings: Settings, now: number) {
  const queue = await queueFor(conn, cards, day, settings, now)
  const open = await repo.openSessionOn(conn, day)
  if (open) {
    const pool = await poolFor(conn, open, now)
    if (progress(pool, now).current) return { queue, open, resume: open, pool }
  }
  const pool = await poolFor(conn, { studyDay: day, queue: queue.ids, pinnedCardId: null }, now)
  return { queue, open, resume: undefined, pool }
}

/** What is waiting today. Reads only. */
export function getToday(db: Db, _input: unknown, now: number): Promise<Result<TodayView>> {
  return guard(async () => {
    const conn = db.orm
    const day = studyDayOf(now)
    const { scheduler, settings } = await schedulerFor(conn)
    const light = await repo.lightCards(conn)
    const cards = light.map((c) => toQueueCard(c, scheduler, now))
    const { queue, resume, pool } = await reviewNow(conn, cards, day, settings, now)

    // What the review would start with: one card for each note in the session's pool.
    const byId = new Map(cards.map((c) => [c.id, c]))
    const due = { fi: 0, en: 0 }
    const fresh = { fi: 0, en: 0 }
    const counted = new Set<string>()
    for (const { id, noteId } of [...(pool.pinned ? [pool.pinned] : []), ...pool.queue, ...pool.learning]) {
      const card = byId.get(id)
      if (!card || counted.has(noteId)) continue
      counted.add(noteId)
      const count = card.state === 0 ? fresh : due
      count[card.track]++
    }

    const chapters = new Map<string, TodayView['acquiring'][number] & { position: number; active: boolean }>()
    light.forEach((c, i) => {
      const stage = cards[i]?.stage
      if (!c.collectionId) return
      let chapter = chapters.get(c.collectionId)
      if (!chapter) {
        chapter = { collectionId: c.collectionId, title: c.collectionTitle, settled: 0, total: 0, position: c.collectionPosition, active: false }
        chapters.set(c.collectionId, chapter)
      }
      chapter.total++
      if (stage === 'settled') chapter.settled++
      if (stage === 'acquisition') chapter.active = true
    })

    let nextDueAt: number | null = null
    if (counted.size === 0 && cards.length > 0) {
      const graded = gradedNotes(await repo.gradedOn(conn, day))
      const tomorrow = studyDayEnd(day)
      nextDueAt = cards.reduce((soonest, c) => {
        // Anything already open to study but not queued is held until tomorrow.
        const from = c.state === 0 ? tomorrow : availableAt(c)
        const at = isBuried(c, graded) ? Math.max(from, tomorrow) : isDue(c, now, day) ? tomorrow : from
        return Math.min(soonest, at)
      }, Number.MAX_SAFE_INTEGER)
    }

    return ok({
      studyDay: day,
      due,
      fresh,
      estimatedMinutes: estimateMinutes(counted.size, await repo.recentDurations(conn)),
      openSessionId: resume?.id ?? null,
      acquiring: [...chapters.values()]
        .filter((c) => c.active)
        .sort((a, b) => a.position - b.position)
        .map(({ collectionId, title, settled, total }) => ({ collectionId, title, settled, total })),
      nextDueAt,
      newHeldBack: queue.newHeldBack,
    })
  })
}

/** Resumes today's open session if it has something left, else builds a new queue. */
export function startSession(db: Db, _input: unknown, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const session = await db.write(now, async () => {
      const conn = db.orm
      const day = studyDayOf(now)
      const { scheduler, settings } = await schedulerFor(conn)
      const cards = (await repo.lightCards(conn, { now, day })).map((c) => toQueueCard(c, scheduler, now))
      const { queue, open, resume } = await reviewNow(conn, cards, day, settings, now)
      if (resume) {
        await repo.updateSession(conn, resume.id, { lastActiveAt: now })
        return resume
      }
      // A finished session stays, so that its last grade can still be undone.
      if (open && queue.ids.length === 0) return open
      return conn.transaction((tx) => repo.replaceSession(tx, day, queue.ids, now))
    })
    return ok(await view(db.orm, session, now))
  })
}

export function getSession(db: Db, input: { sessionId: string }, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = SessionInput.safeParse(input)
    if (!parsed.success) return badInput()
    const session = await repo.getSessionRow(db.orm, parsed.data.sessionId)
    if (!session) return noSession()
    if (session.endedAt !== null) return closedSession()
    if (isStale(session, now)) {
      await db.write(now, () => repo.updateSession(db.orm, session.id, { endedAt: now }))
      return closedSession()
    }
    return ok(await view(db.orm, session, now))
  })
}

/**
 * Saves one grade and its log row in one transaction. The attempt id is checked first, so sending the
 * same attempt again changes nothing and succeeds.
 */
export function gradeCard(db: Db, input: GradeInput, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = GradeInput.safeParse(input)
    if (!parsed.success) return badInput()
    const data = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const earlier = await repo.logByAttempt(tx, data.attemptId)
        if (earlier) {
          const session = earlier.sessionId === null ? undefined : await repo.getSessionRow(tx, earlier.sessionId)
          return session ? ok(session) : noSession()
        }
        const session = await repo.getSessionRow(tx, data.sessionId)
        if (!session) return noSession()
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        const card = await repo.getCard(tx, data.cardId)
        if (!card || card.deletedAt !== null || card.suspendedAt !== null || card.noteDeletedAt !== null)
          return fail('not_found', 'That card is no longer there.')
        if (card.version !== data.version) return changedCard()
        // One card per note per study day (REQ-004).
        if (isBuried(card, gradedNotes(await repo.gradedOn(tx, session.studyDay)))) return changedCard()
        const { scheduler, settings, weightsId } = await schedulerFor(tx)
        await repo.saveReview(tx, scheduler, {
          card,
          grade: data.grade,
          slip: false,
          sessionId: session.id,
          attemptId: data.attemptId,
          studyDay: session.studyDay,
          durationMs: data.durationMs,
          answerText: data.answerText,
          weightsId,
          settings: { desiredRetention: settings.desiredRetention, maximumIntervalDays: settings.maximumIntervalDays },
          now,
        })
        const change = { position: session.position + 1, lastActiveAt: now, pinnedCardId: null }
        await repo.updateSession(tx, session.id, change)
        return ok({ ...session, ...change })
      }),
    )
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/**
 * Takes back the session's newest grade, named by its attempt, and shows that card again (REQ-002).
 * Sending the same request again changes nothing.
 */
export function undoGrade(db: Db, input: UndoInput, now: number): Promise<Result<SessionView>> {
  return guard(async () => {
    const parsed = UndoInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { sessionId, attemptId } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const session = await repo.getSessionRow(tx, sessionId)
        if (!session) return noSession()
        const log = await repo.logByAttempt(tx, attemptId)
        if (!log || log.sessionId !== session.id) return fail('not_found', 'That grade is not part of this session.')
        if (log.rolledBackAt !== null) return ok(session)
        if (session.endedAt !== null || isStale(session, now)) return closedSession()
        if ((await repo.latestSessionLog(tx, session.id))?.id !== log.id) return changedCard()
        const card = await repo.getCard(tx, log.cardId)
        if (!card || (await repo.newestCardLog(tx, log.cardId)) !== log.id) return changedCard()
        const { scheduler, weightsId } = await schedulerFor(tx)
        await repo.undoReview(tx, scheduler, card, log, weightsId, now)
        const change = { position: Math.max(0, session.position - 1), lastActiveAt: now, pinnedCardId: card.id }
        await repo.updateSession(tx, session.id, change)
        return ok({ ...session, ...change })
      }),
    )
    return outcome.ok ? ok(await view(db.orm, outcome.data, now)) : outcome
  })
}

/** Replaces a card's prompt and answer. Its schedule is not touched. */
export function editCard(db: Db, input: EditCardInput, now: number): Promise<Result<StudyCard>> {
  return guard(async () => {
    const parsed = EditCardInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { cardId, version, prompt, answer } = parsed.data
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const card = await repo.getCard(tx, cardId)
        if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return fail('not_found', 'That card is no longer there.')
        if (card.version !== version) return changedCard()
        await repo.updateCardContent(tx, card, prompt, answer, now)
        return ok(null)
      }),
    )
    if (!outcome.ok) return outcome
    const { scheduler } = await schedulerFor(db.orm)
    return ok(await studyCard(db.orm, scheduler, cardId, now))
  })
}

export function endSession(db: Db, input: { sessionId: string }, now: number): Promise<Result<null>> {
  return guard(async () => {
    const parsed = SessionInput.safeParse(input)
    if (!parsed.success) return badInput()
    return db.write(now, async () => {
      const session = await repo.getSessionRow(db.orm, parsed.data.sessionId)
      if (!session) return noSession()
      if (session.endedAt === null) await repo.updateSession(db.orm, session.id, { endedAt: now })
      return ok(null)
    })
  })
}

/** Takes `input` and `now` only to have the same shape as the others. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function getSettings(db: Db, _input: unknown, _now: number): Promise<Result<Settings>> {
  return guard(async () => ok(await repo.readSettings(db.orm)))
}

export function saveSettings(db: Db, input: z.input<typeof Settings>, now: number): Promise<Result<Settings>> {
  return guard(async () => {
    const parsed = Settings.safeParse(input)
    if (!parsed.success) return badInput()
    await db.write(now, () => repo.writeSettings(db.orm, parsed.data))
    return ok(parsed.data)
  })
}
