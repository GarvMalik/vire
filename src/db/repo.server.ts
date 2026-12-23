/** The only code that reads and writes the tables. Writers must run inside `db.write` and one transaction. */
import { and, desc, eq, isNull, sql, type SQL } from 'drizzle-orm'
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import { v7 as uuidv7 } from 'uuid'
import { pick, type Scheduler, type SchedulerCard } from '../lib/srs/scheduler'
import { isLeech, isMiss, summarise } from '../lib/srs/stage'
import { CardAnswer, CardPrompt, STUDY_MODES, type Mode, type Track } from '../lib/shared/card'
import { studyDayEnd, type StudyDay } from '../lib/shared/day'
import { DEFAULT_SETTINGS, Grade, Settings, type SchedulerState } from '../lib/shared/scheduling'
import { LogSettings, NoteData, readJson, SessionQueue, Weights, writeJson } from './json.server'
import * as t from './schema'

/** The database itself or a transaction on it. */
export type Conn = LibSQLDatabase | Parameters<Parameters<LibSQLDatabase['transaction']>[0]>[0]

export type CardRow = typeof t.cards.$inferSelect
export type LogRow = typeof t.reviewLogs.$inferSelect
export type SessionRow = Omit<typeof t.sessions.$inferSelect, 'queue'> & { queue: string[] }

export const toCard = (row: CardRow): SchedulerCard => ({ cardId: row.id, ...pick(row as SchedulerState) })

// ---- cards ----

/** What the queue needs of a card. No JSON is read for cards that will not be shown. */
export type LightCard = {
  id: string
  noteId: string
  track: Track
  state: SchedulerState['state']
  stability: number
  stabilityFast: number
  difficulty: number
  dueAt: number
  lastReviewAt: number | null
  successDays: number
  firstRating: number | null
  collectionId: string
  collectionTitle: string
  collectionPosition: number
  notePosition: number
}

/**
 * libsql takes several microseconds per value to build row objects, which is most of a second at
 * 10,000 cards. So long lists come back as one JSON text. Reals may lose their last digit on the way,
 * which is why nothing read like this is ever written back.
 */
export async function packed<T>(conn: Conn, query: SQL, names: readonly (keyof T & string)[]): Promise<T[]> {
  const row = await conn.get<{ rows: string }>(query)
  const values = JSON.parse(row?.rows ?? '[]') as unknown[][]
  return values.map((v) => {
    const out: Record<string, unknown> = {}
    for (let i = 0; i < names.length; i++) out[names[i] as string] = v[i]
    return out as T
  })
}

/**
 * `isDue` of src/lib/srs/due.ts as a condition on `cards AS c`. The unary `+` keeps SQLite off the
 * (state, due_at) index: with this OR it would reorder the joins and take seconds at 10,000 cards.
 */
const isDueSql = (now: number, day: StudyDay): SQL =>
  sql`((+c.state = 2 AND +c.due_at < ${studyDayEnd(day)}) OR (+c.state IN (1, 3) AND +c.due_at <= ${now}))`

/** Cards of the modes the study view can show; no queue or count includes the others. */
export const studied: SQL = sql`c.mode IN (${sql.raw(STUDY_MODES.map((m) => `'${m}'`).join(', '))})`

/**
 * One query. New cards only from started collections (REQ-024). With `dueBy`, only new cards and cards
 * due then.
 */
export function lightCardsQuery(dueBy?: { now: number; day: StudyDay }): SQL {
  const due = dueBy === undefined ? sql`` : sql`AND (c.state = 0 OR ${isDueSql(dueBy.now, dueBy.day)})`
  // A note in several collections is blocked under the first started one, else the first of them: with
  // min(), SQLite takes the other columns from the same row. A captured note that the user put into a
  // supplied chapter counts as started even if the chapter is not.
  return sql`
    WITH main AS MATERIALIZED (
      SELECT cn.note_id, col.id, col.title, col.position, cn.position AS note_position,
             sum(col.started_at IS NOT NULL) AS started, sum(col.origin = 'supplied') AS supplied,
             min((col.started_at IS NULL) || printf('%012d', col.position + 1000000) || col.id) AS first
      FROM collection_notes cn JOIN collections col ON col.id = cn.collection_id
      GROUP BY cn.note_id
    )
    SELECT json_group_array(json_array(
      c.id, c.note_id, n.track, c.state, c.stability, c.stability_fast, c.difficulty, c.due_at, c.last_review_at,
      c.success_days, c.first_rating, coalesce(main.id, ''), coalesce(main.title, ''),
      coalesce(main.position, 0), coalesce(main.note_position, 0)
    )) AS rows
    FROM cards c
    JOIN notes n ON n.id = c.note_id
    LEFT JOIN main ON main.note_id = c.note_id
    WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied}
      AND (c.state <> 0 OR main.started > 0 OR (n.origin = 'user' AND main.supplied > 0)) ${due}
  `
}

export async function lightCards(conn: Conn, dueBy?: { now: number; day: StudyDay }): Promise<LightCard[]> {
  return packed<LightCard>(conn, lightCardsQuery(dueBy), [
    'id', 'noteId', 'track', 'state', 'stability', 'stabilityFast', 'difficulty', 'dueAt', 'lastReviewAt',
    'successDays', 'firstRating', 'collectionId', 'collectionTitle', 'collectionPosition', 'notePosition',
  ])
}

export type CardRef = { id: string; noteId: string; dueAt: number }

/** Of `ids`, in their order, those still to be studied: not gone, and new or due. */
export function liveQueueQuery(ids: readonly string[], now: number, day: StudyDay): SQL {
  return sql`
    SELECT json_group_array(json_array(c.id, c.note_id, c.due_at) ORDER BY q.key) AS rows
    FROM json_each(${JSON.stringify(ids)}) q
    -- CROSS JOIN fixes the order: the queue outside, one primary-key look-up each.
    CROSS JOIN cards c ON c.id = q.value
    CROSS JOIN notes n ON n.id = c.note_id
    WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied}
      AND (c.state <> 0 OR EXISTS (
        SELECT 1 FROM collection_notes cn JOIN collections col ON col.id = cn.collection_id
        WHERE cn.note_id = c.note_id AND (col.started_at IS NOT NULL OR (n.origin = 'user' AND col.origin = 'supplied'))
      ))
      AND (c.state = 0 OR ${isDueSql(now, day)})
  `
}

export async function liveQueue(conn: Conn, ids: readonly string[], now: number, day: StudyDay): Promise<CardRef[]> {
  return packed<CardRef>(conn, liveQueueQuery(ids, now, day), ['id', 'noteId', 'dueAt'])
}

/** Cards in their learning or relearning steps that are due by `dueBy`, or all of them. */
export function learningCardsQuery(dueBy?: number): SQL {
  const due = dueBy === undefined ? sql`` : sql`AND c.due_at <= ${dueBy}`
  return sql`
    SELECT c.id, c.note_id AS noteId, c.due_at AS dueAt FROM cards c JOIN notes n ON n.id = c.note_id
    WHERE c.state IN (1, 3) AND c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied} ${due}
    ORDER BY c.due_at, c.id
  `
}

export async function learningCards(conn: Conn, dueBy?: number): Promise<CardRef[]> {
  return conn.all<CardRef>(learningCardsQuery(dueBy))
}

export async function getCard(conn: Conn, cardId: string): Promise<(CardRow & { track: Track; noteDeletedAt: number | null }) | undefined> {
  const row = await conn
    .select({ card: t.cards, track: t.notes.track, noteDeletedAt: t.notes.deletedAt })
    .from(t.cards)
    .innerJoin(t.notes, eq(t.notes.id, t.cards.noteId))
    .where(eq(t.cards.id, cardId))
    .get()
  return row ? { ...row.card, track: row.track, noteDeletedAt: row.noteDeletedAt } : undefined
}

export type CardContent = {
  row: CardRow
  track: Track
  collection: string | null
  prompt: CardPrompt
  answer: CardAnswer
}

/** A card with its text, parsed. Only for cards that are about to be shown. */
export async function cardContent(conn: Conn, cardId: string): Promise<CardContent | undefined> {
  const card = await getCard(conn, cardId)
  if (!card) return undefined
  const collection = await conn
    .select({ title: t.collections.title })
    .from(t.collectionNotes)
    .innerJoin(t.collections, eq(t.collections.id, t.collectionNotes.collectionId))
    .where(eq(t.collectionNotes.noteId, card.noteId))
    .orderBy(sql`${t.collections.startedAt} IS NULL`, t.collections.position, t.collections.id)
    .limit(1)
    .get()
  return {
    row: card,
    track: card.track,
    collection: collection?.title ?? null,
    prompt: readJson(CardPrompt, card.prompt),
    answer: readJson(CardAnswer, card.answer),
  }
}

/** The caller has checked the version. Marks the note as edited, so a content update leaves it alone. */
export async function updateCardContent(conn: Conn, card: CardRow, prompt: CardPrompt, answer: CardAnswer, now: number): Promise<void> {
  await conn
    .update(t.cards)
    .set({ prompt: writeJson(CardPrompt, prompt), answer: writeJson(CardAnswer, answer), version: card.version + 1 })
    .where(eq(t.cards.id, card.id))
  await conn.update(t.notes).set({ editedAt: now }).where(eq(t.notes.id, card.noteId))
}

export async function updateNote(conn: Conn, noteId: string, change: { lemma: string; data: NoteData }, now: number): Promise<boolean> {
  const done = await conn
    .update(t.notes)
    .set({ lemma: change.lemma, data: writeJson(NoteData, change.data), editedAt: now })
    .where(and(eq(t.notes.id, noteId), isNull(t.notes.deletedAt)))
  return done.rowsAffected > 0
}

// ---- reviews ----

export async function logByAttempt(conn: Conn, attemptId: string): Promise<LogRow | undefined> {
  return conn.select().from(t.reviewLogs).where(eq(t.reviewLogs.attemptId, attemptId)).get()
}

/** Cards graded on a study day, from rows that are not rolled back. */
export async function gradedOn(conn: Conn, studyDay: string): Promise<{ cardId: string; noteId: string }[]> {
  return conn.all(sql`
    SELECT DISTINCT l.card_id AS cardId, c.note_id AS noteId
    FROM review_logs l JOIN cards c ON c.id = l.card_id
    WHERE l.study_day = ${studyDay} AND l.rolled_back_at IS NULL
  `)
}

export async function newIntroducedOn(conn: Conn, studyDay: string): Promise<Record<Track, number>> {
  const rows = await conn.all<{ track: Track; n: number }>(sql`
    SELECT n.track, count(DISTINCT l.card_id) AS n
    FROM review_logs l JOIN cards c ON c.id = l.card_id JOIN notes n ON n.id = c.note_id
    WHERE l.study_day = ${studyDay} AND l.rolled_back_at IS NULL AND l.state = 0
    GROUP BY n.track
  `)
  const out = { fi: 0, en: 0 }
  for (const row of rows) out[row.track] = row.n
  return out
}

/** Average cards reviewed on the days with any reviews, from `since` up to but not including `before`. */
export async function usualDailyLoad(conn: Conn, since: string, before: string): Promise<number> {
  const row = await conn.get<{ load: number | null }>(sql`
    SELECT avg(n) AS load FROM (
      SELECT count(DISTINCT card_id) AS n FROM review_logs
      WHERE study_day >= ${since} AND study_day < ${before} AND rolled_back_at IS NULL
      GROUP BY study_day
    )
  `)
  return row?.load ?? 0
}

export async function recentDurations(conn: Conn): Promise<number[]> {
  const rows = await conn
    .select({ ms: t.reviewLogs.durationMs })
    .from(t.reviewLogs)
    .where(and(isNull(t.reviewLogs.rolledBackAt), sql`${t.reviewLogs.durationMs} > 0`))
    .orderBy(desc(t.reviewLogs.reviewedAt))
    .limit(200)
  return rows.map((r) => r.ms)
}

/**
 * "Newest" is the order of saving, which the rowid keeps (also through VACUUM, which copies in that
 * order). The clock can be set back between two grades.
 */
const saved = sql`${t.reviewLogs}.rowid`

/** The card's reviews that are not rolled back, oldest first. */
export async function cardHistory(conn: Conn, cardId: string): Promise<LogRow[]> {
  return conn
    .select()
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.cardId, cardId), isNull(t.reviewLogs.rolledBackAt)))
    .orderBy(saved)
}

async function derived(conn: Conn, cardId: string) {
  const history = await cardHistory(conn, cardId)
  return summarise(history.map((l) => ({ rating: Grade.parse(l.rating), slip: l.slip, studyDay: l.studyDay })))
}

export type NewReview = {
  card: CardRow
  grade: Grade
  slip: boolean
  sessionId: string | null
  attemptId: string
  studyDay: string
  durationMs: number
  answerText: string | null
  weightsId: string | null
  settings: LogSettings
  now: number
}

/** Saves the new card state and its log row. Call inside one transaction. */
export async function saveReview(conn: Conn, scheduler: Scheduler, input: NewReview): Promise<void> {
  const { card, grade, slip } = input
  const { state, record } = scheduler.review(toCard(card), grade, input.now)
  await conn.insert(t.reviewLogs).values({
    id: uuidv7(),
    cardId: card.id,
    sessionId: input.sessionId,
    attemptId: input.attemptId,
    rating: grade,
    slip,
    ...record.before,
    misses: card.misses,
    leechAt: card.leechAt,
    reviewedAt: record.reviewedAt,
    studyDay: input.studyDay,
    durationMs: input.durationMs,
    answerText: input.answerText,
    weightsId: input.weightsId,
    settings: writeJson(LogSettings, input.settings),
  })
  const misses = card.misses + (isMiss(card.state, grade, slip) ? 1 : 0)
  const leech = card.leechAt === null && isLeech({ misses, reformulatedAt: card.reformulatedAt, s90: scheduler.s90(state) })
  await conn
    .update(t.cards)
    .set({
      ...state,
      misses,
      leechAt: leech ? record.reviewedAt : card.leechAt,
      version: card.version + 1,
      ...(await derived(conn, card.id)),
    })
    .where(eq(t.cards.id, card.id))
}

export async function latestSessionLog(conn: Conn, sessionId: string): Promise<LogRow | undefined> {
  return conn
    .select()
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.sessionId, sessionId), isNull(t.reviewLogs.rolledBackAt)))
    .orderBy(desc(saved))
    .limit(1)
    .get()
}

export async function reviewsInSession(conn: Conn, sessionId: string): Promise<number> {
  const row = await conn
    .select({ n: sql<number>`count(*)` })
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.sessionId, sessionId), isNull(t.reviewLogs.rolledBackAt)))
    .get()
  return row?.n ?? 0
}

const before = (log: LogRow): SchedulerState => pick(log as SchedulerState)

/**
 * Marks `log`, the card's newest review, as rolled back and puts the card back as it was.
 * With the same weights as then, ts-fsrs `rollback()` gives that state exactly; after a change of
 * weights it is rebuilt from the remaining history. Call inside one transaction.
 */
export async function undoReview(conn: Conn, scheduler: Scheduler, card: CardRow, log: LogRow, weightsId: string | null, now: number): Promise<void> {
  await conn.update(t.reviewLogs).set({ rolledBackAt: now }).where(eq(t.reviewLogs.id, log.id))
  let state: SchedulerState
  if (log.weightsId === weightsId) {
    state = scheduler.rollback(toCard(card), {
      cardId: card.id,
      rating: Grade.parse(log.rating),
      reviewedAt: log.reviewedAt,
      before: before(log),
    })
  } else {
    const history = await cardHistory(conn, card.id)
    const first = history[0]
    state = first
      ? scheduler.replay(card.id, before(first), history.map((l) => ({ rating: Grade.parse(l.rating), reviewedAt: l.reviewedAt })))
      : before(log)
  }
  // A card reformulated since then has had its count reset, which undo leaves alone (REQ-008).
  const reformulated = card.reformulatedAt !== null && card.reformulatedAt > log.reviewedAt
  await conn
    .update(t.cards)
    .set({
      ...state,
      ...(reformulated ? {} : { misses: log.misses, leechAt: log.leechAt }),
      version: card.version + 1,
      ...(await derived(conn, card.id)),
    })
    .where(eq(t.cards.id, card.id))
}

export async function newestCardLog(conn: Conn, cardId: string): Promise<string | undefined> {
  const row = await conn
    .select({ id: t.reviewLogs.id })
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.cardId, cardId), isNull(t.reviewLogs.rolledBackAt)))
    .orderBy(desc(saved))
    .limit(1)
    .get()
  return row?.id
}

// ---- sessions ----

const session = (row: typeof t.sessions.$inferSelect): SessionRow => ({ ...row, queue: readJson(SessionQueue, row.queue) })

export async function getSessionRow(conn: Conn, id: string): Promise<SessionRow | undefined> {
  const row = await conn.select().from(t.sessions).where(eq(t.sessions.id, id)).get()
  return row && session(row)
}

export async function openSessionOn(conn: Conn, studyDay: string): Promise<SessionRow | undefined> {
  const row = await conn
    .select()
    .from(t.sessions)
    .where(and(isNull(t.sessions.endedAt), eq(t.sessions.studyDay, studyDay)))
    .orderBy(desc(t.sessions.startedAt), desc(t.sessions.id))
    .limit(1)
    .get()
  return row && session(row)
}

/** Closes every open session and starts a new one with this queue. */
export async function replaceSession(conn: Conn, studyDay: string, queue: string[], now: number): Promise<SessionRow> {
  await conn.update(t.sessions).set({ endedAt: now }).where(isNull(t.sessions.endedAt))
  const row = { id: uuidv7(), kind: 'study' as const, studyDay, position: 0, startedAt: now, lastActiveAt: now, endedAt: null, pinnedCardId: null }
  await conn.insert(t.sessions).values({ ...row, queue: writeJson(SessionQueue, queue) })
  return { ...row, queue }
}

export async function updateSession(
  conn: Conn,
  id: string,
  change: Partial<Pick<SessionRow, 'position' | 'lastActiveAt' | 'endedAt' | 'pinnedCardId'>>,
): Promise<void> {
  await conn.update(t.sessions).set(change).where(eq(t.sessions.id, id))
}

// ---- settings and weights ----

export async function readSettings(conn: Conn): Promise<Settings> {
  const row = await conn.select().from(t.settings).where(eq(t.settings.key, 'app')).get()
  return row ? readJson(Settings, row.value) : DEFAULT_SETTINGS
}

export async function writeSettings(conn: Conn, value: Settings): Promise<void> {
  const text = writeJson(Settings, value)
  await conn.insert(t.settings).values({ key: 'app', value: text }).onConflictDoUpdate({ target: t.settings.key, set: { value: text } })
}

export async function activeWeights(conn: Conn): Promise<{ id: string; weights: number[] } | null> {
  const row = await conn
    .select()
    .from(t.weightSets)
    .where(and(eq(t.weightSets.model, 'FSRS-7'), eq(t.weightSets.active, true)))
    .get()
  return row ? { id: row.id, weights: readJson(Weights, row.weights) } : null
}

// ---- content ----

export type ContentNote = {
  contentKey: string
  track: Track
  kind: 'word' | 'phrase' | 'sentence' | 'concept'
  lemma: string
  data: NoteData
  /** A starter collection counts as started. */
  collection: { contentKey: string; title: string; position: number }
  position: number
  source: string
  licence: string
  cards: { mode: Mode; prompt: CardPrompt; answer: CardAnswer }[]
}

/** Adds starter notes that are not there yet, by content key. Never changes an existing one. */
export async function addContent(conn: Conn, scheduler: Scheduler, items: readonly ContentNote[], now: number): Promise<number> {
  let added = 0
  for (const item of items) {
    const exists = await conn.select({ id: t.notes.id }).from(t.notes).where(eq(t.notes.contentKey, item.contentKey)).get()
    if (exists) continue
    const { contentKey, title, position } = item.collection
    await conn
      .insert(t.collections)
      .values({ id: uuidv7(), kind: 'chapter', track: item.track, title, position, origin: 'supplied', contentKey, startedAt: now })
      .onConflictDoNothing()
    const collection = await conn.select({ id: t.collections.id }).from(t.collections).where(eq(t.collections.contentKey, contentKey)).get()
    if (!collection) throw new Error(`Collection ${contentKey} was not saved.`)
    const noteId = uuidv7()
    await conn.insert(t.notes).values({
      id: noteId,
      track: item.track,
      kind: item.kind,
      lemma: item.lemma,
      data: writeJson(NoteData, item.data),
      origin: 'supplied',
      source: item.source,
      licence: item.licence,
      reviewStatus: 'needs-review',
      contentKey: item.contentKey,
    })
    await conn.insert(t.collectionNotes).values({ collectionId: collection.id, noteId, position: item.position })
    for (const [place, card] of item.cards.entries()) {
      await conn.insert(t.cards).values({
        ...scheduler.newState(now),
        place,
        id: uuidv7(),
        noteId,
        mode: card.mode,
        prompt: writeJson(CardPrompt, card.prompt),
        answer: writeJson(CardAnswer, card.answer),
      })
    }
    added++
  }
  return added
}
