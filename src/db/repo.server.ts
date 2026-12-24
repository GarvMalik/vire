/** The only code that reads and writes the tables. Writers must run inside `db.write` and one transaction. */
import { and, desc, eq, isNull, lt, ne, or, sql, type SQL } from 'drizzle-orm'
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import { v7 as uuidv7 } from 'uuid'
import { DISPERSION_MIN_DAYS, disperseSiblingDueAt } from '../lib/srs/due'
import { pick, type Scheduler, type SchedulerCard } from '../lib/srs/scheduler'
import { isLeech, isMiss, summarise } from '../lib/srs/stage'
import { CardAnswer, CardPrompt, STUDY_MODES, type Mode, type Track } from '../lib/shared/card'
import { studyDayEnd, studyDayOf, type StudyDay } from '../lib/shared/day'
import { DEFAULT_SETTINGS, Grade, Settings, type SchedulerState } from '../lib/shared/scheduling'
import { extrasOf, LogSettings, NoteData, readJson, SessionQueue, Weights, writeJson, type CardExtras } from './json.server'
import * as t from './schema'

/** The database itself or a transaction on it. */
export type Conn = LibSQLDatabase | Parameters<Parameters<LibSQLDatabase['transaction']>[0]>[0]

export type CardRow = typeof t.cards.$inferSelect
export type LogRow = typeof t.reviewLogs.$inferSelect
export type PracticeLogRow = typeof t.practiceLogs.$inferSelect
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
  collectionCefr: string | null
  tier: number | null
  buriedUntilDay: string | null
  introducedAt: number | null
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
      SELECT cn.note_id, col.id, cn.position AS note_position,
             sum(col.started_at IS NOT NULL) AS started, sum(col.origin = 'supplied') AS supplied,
             min((col.started_at IS NULL) || printf('%012d', col.position + 1000000) || col.id) AS first
      FROM collection_notes cn JOIN collections col ON col.id = cn.collection_id
      GROUP BY cn.note_id
    )
    SELECT json_group_array(json_array(
      c.id, c.note_id, n.track, c.state, c.stability, c.stability_fast, c.difficulty, c.due_at, c.last_review_at,
      c.success_days, c.first_rating, coalesce(main.id, ''),
      coalesce(main.note_position, 0),
      CASE WHEN c.state = 0 THEN CAST(json_extract(n.data, '$.detail.tier') AS INTEGER) END,
      c.buried_until_day,
      CASE WHEN c.state = 0 THEN n.introduced_at END
    )) AS rows
    FROM cards c
    JOIN notes n ON n.id = c.note_id
    LEFT JOIN main ON main.note_id = c.note_id
    WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied}
      AND (c.state <> 0 OR main.started > 0 OR (n.origin = 'user' AND main.supplied > 0)) ${due}
  `
}

export async function lightCards(conn: Conn, dueBy?: { now: number; day: StudyDay }): Promise<LightCard[]> {
  const colRows = await conn
    .select({ id: t.collections.id, title: t.collections.title, position: t.collections.position, cefr: t.collections.cefr })
    .from(t.collections)
  const cols = new Map(colRows.map((col) => [col.id, col]))
  const row = await conn.get<{ rows: string }>(lightCardsQuery(dueBy))
  const values = JSON.parse(row?.rows ?? '[]') as unknown[][]
  const out = new Array<LightCard>(values.length)
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as [
      string, string, Track, SchedulerState['state'], number, number, number, number, number | null,
      number, number | null, string, number, number | null, string | null, number | null,
    ]
    const col = cols.get(v[11])
    out[i] = {
      id: v[0],
      noteId: v[1],
      track: v[2],
      state: v[3],
      stability: v[4],
      stabilityFast: v[5],
      difficulty: v[6],
      dueAt: v[7],
      lastReviewAt: v[8],
      successDays: v[9],
      firstRating: v[10],
      collectionId: v[11],
      collectionTitle: col?.title ?? '',
      collectionPosition: col?.position ?? 0,
      notePosition: v[12],
      collectionCefr: col?.cefr ?? null,
      tier: v[13],
      buriedUntilDay: v[14],
      introducedAt: v[15],
    }
  }
  return out
}

export type ScopedLightCard = LightCard & { place: number }

/** Active cards belonging to one specific chapter or pack, optionally narrowed to a set of item content keys (R8.2.2-R8.2.3). */
export async function scopedLightCards(conn: Conn, collectionId: string, itemKeys?: readonly string[]): Promise<ScopedLightCard[]> {
  const keyFilter =
    itemKeys === undefined
      ? sql``
      : sql`AND n.content_key IN (SELECT value FROM json_each(${JSON.stringify(itemKeys)}))`
  return packed<ScopedLightCard>(
    conn,
    sql`
      SELECT json_group_array(json_array(
        c.id, c.note_id, n.track, c.state, c.stability, c.stability_fast, c.difficulty, c.due_at, c.last_review_at,
        c.success_days, c.first_rating, col.id, col.title, col.position, cn.position, col.cefr,
        CAST(json_extract(n.data, '$.detail.tier') AS INTEGER), c.buried_until_day, n.introduced_at, c.place
      )) AS rows
      FROM collection_notes cn
      JOIN collections col ON col.id = cn.collection_id
      JOIN notes n ON n.id = cn.note_id
      JOIN cards c ON c.note_id = n.id
      WHERE cn.collection_id = ${collectionId}
        AND c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied} ${keyFilter}
    `,
    [
      'id', 'noteId', 'track', 'state', 'stability', 'stabilityFast', 'difficulty', 'dueAt', 'lastReviewAt',
      'successDays', 'firstRating', 'collectionId', 'collectionTitle', 'collectionPosition', 'notePosition', 'collectionCefr', 'tier', 'buriedUntilDay', 'introducedAt', 'place',
    ],
  )
}

export type CardRef = { id: string; noteId: string; dueAt: number }

/** Of `ids`, in their order, those still to be studied: not gone, not snoozed, and new or due. */
export function liveQueueQuery(ids: readonly string[], now: number, day: StudyDay, drill = false): SQL {
  // A drill is made of settled cards, which need not be due.
  const open = drill
    ? sql`c.state <> 0`
    : sql`(c.state <> 0 OR EXISTS (
        SELECT 1 FROM collection_notes cn JOIN collections col ON col.id = cn.collection_id
        WHERE cn.note_id = c.note_id AND (col.started_at IS NOT NULL OR (n.origin = 'user' AND col.origin = 'supplied'))
      ))
      AND (c.state = 0 OR ${isDueSql(now, day)})
      AND (c.buried_until_day IS NULL OR c.buried_until_day <= ${day})`
  return sql`
    SELECT json_group_array(json_array(c.id, c.note_id, c.due_at) ORDER BY q.key) AS rows
    FROM json_each(${JSON.stringify(ids)}) q
    -- CROSS JOIN fixes the order: the queue outside, one primary-key look-up each.
    CROSS JOIN cards c ON c.id = q.value
    CROSS JOIN notes n ON n.id = c.note_id
    WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied}
      AND ${open}
  `
}

export async function liveQueue(conn: Conn, ids: readonly string[], now: number, day: StudyDay, drill = false): Promise<CardRef[]> {
  return packed<CardRef>(conn, liveQueueQuery(ids, now, day, drill), ['id', 'noteId', 'dueAt'])
}

/** Active (non-deleted, non-suspended) cards from a cram queue slice, preserving order and duplicates. */
export async function cramQueueCards(conn: Conn, ids: readonly string[]): Promise<CardRef[]> {
  if (ids.length === 0) return []
  return packed<CardRef>(
    conn,
    sql`
      SELECT json_group_array(json_array(c.id, c.note_id, c.due_at) ORDER BY q.key) AS rows
      FROM json_each(${JSON.stringify(ids)}) q
      CROSS JOIN cards c ON c.id = q.value
      CROSS JOIN notes n ON n.id = c.note_id
      WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied}
    `,
    ['id', 'noteId', 'dueAt'],
  )
}

/** Cards in their learning or relearning steps that are due by `dueBy`, or all of them. */
export function learningCardsQuery(dueBy?: number, studyDay?: StudyDay): SQL {
  const due = dueBy === undefined ? sql`` : sql`AND c.due_at <= ${dueBy}`
  const bury = studyDay === undefined ? sql`` : sql`AND (c.buried_until_day IS NULL OR c.buried_until_day <= ${studyDay})`
  return sql`
    SELECT c.id, c.note_id AS noteId, c.due_at AS dueAt FROM cards c JOIN notes n ON n.id = c.note_id
    WHERE c.state IN (1, 3) AND c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${studied} ${due} ${bury}
    ORDER BY c.due_at, c.id
  `
}

export async function learningCards(conn: Conn, dueBy?: number, studyDay?: StudyDay): Promise<CardRef[]> {
  return conn.all<CardRef>(learningCardsQuery(dueBy, studyDay))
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
  noteKind: typeof t.notes.$inferSelect.kind
  lemma: string
  noteData: NoteData
  collection: string | null
  prompt: CardPrompt
  answer: CardAnswer
} & CardExtras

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
  const note = await conn
    .select({ kind: t.notes.kind, lemma: t.notes.lemma, data: t.notes.data, pending: t.notes.pendingUpdate })
    .from(t.notes)
    .where(eq(t.notes.id, card.noteId))
    .get()
  const emptyData: NoteData = {
    text: '',
    gloss: null,
    detail: { nuance: null, spoken: null, forms: [], examples: [], strength: null, register: null, collocations: [], near: [] },
  }
  let parsedData: NoteData = emptyData
  if (note) {
    try {
      const checked = NoteData.safeParse(JSON.parse(note.data))
      if (checked.success) parsedData = checked.data
    } catch {
      // Unreadable note.data loses extras/pronunciation, never the review itself (REQ-029).
    }
  }
  return {
    row: card,
    track: card.track,
    noteKind: note?.kind ?? 'word',
    lemma: note?.lemma ?? '',
    noteData: parsedData,
    collection: collection?.title ?? null,
    prompt: readJson(CardPrompt, card.prompt),
    answer: readJson(CardAnswer, card.answer),
    ...extrasOf(note?.data ?? '', note?.pending),
  }
}

/** Sets `notes.introduced_at = now` if not already set. Never writes review_logs or FSRS state (R8.2b.3). */
export async function markNoteIntroduced(conn: Conn, noteId: string, now: number): Promise<void> {
  await conn.run(sql`UPDATE notes SET introduced_at = COALESCE(introduced_at, ${now}) WHERE id = ${noteId}`)
}

export type SessionWaveRow = {
  id: string
  state: number
  reps: number
  introducedAt: number | null
  collectionPosition: number
  tier: number | null
  notePosition: number
}

/** Fast indexed metadata for wave-eligible cards in `session.queue` (only state = 0 or first-reviewed this session; R8.2b.2). */
export async function sessionWaveMeta(
  conn: Conn,
  sessionId: string,
  ids: readonly string[],
): Promise<{ rows: SessionWaveRow[]; firstReviewedInSession: Set<string> }> {
  if (ids.length === 0) return { rows: [], firstReviewedInSession: new Set() }
  const firstReviewed = await conn.all<{ cardId: string }>(sql`
    SELECT DISTINCT card_id AS cardId FROM review_logs
    WHERE session_id = ${sessionId} AND state = 0 AND rolled_back_at IS NULL
  `)
  const firstSet = new Set(firstReviewed.map((r) => r.cardId))
  const firstFilter = firstSet.size === 0 ? sql`c.state = 0` : sql`(c.state = 0 OR c.id IN (SELECT value FROM json_each(${JSON.stringify([...firstSet])})))`
  const rows = await packed<SessionWaveRow>(
    conn,
    sql`
      SELECT json_group_array(json_array(
        c.id, c.state, c.reps, n.introduced_at,
        COALESCE((
          SELECT min(col.position) FROM collection_notes cn JOIN collections col ON col.id = cn.collection_id
          WHERE cn.note_id = c.note_id
        ), 0),
        CAST(json_extract(n.data, '$.detail.tier') AS INTEGER),
        COALESCE((
          SELECT min(cn.position) FROM collection_notes cn WHERE cn.note_id = c.note_id
        ), 0)
      ) ORDER BY q.key) AS rows
      FROM json_each(${JSON.stringify(ids)}) q
      CROSS JOIN cards c ON c.id = q.value
      CROSS JOIN notes n ON n.id = c.note_id
      WHERE c.deleted_at IS NULL AND n.deleted_at IS NULL AND ${firstFilter}
    `,
    ['id', 'state', 'reps', 'introducedAt', 'collectionPosition', 'tier', 'notePosition'],
  )
  return { rows, firstReviewedInSession: firstSet }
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

/** The active study epoch id (latest open row in `study_epochs`, fallback 1). */
export async function activeEpochId(conn: Conn): Promise<number> {
  const row = await conn
    .select({ id: t.studyEpochs.id })
    .from(t.studyEpochs)
    .where(isNull(t.studyEpochs.endedAt))
    .orderBy(desc(t.studyEpochs.id))
    .limit(1)
    .get()
  return row?.id ?? 1
}

export async function logByAttempt(conn: Conn, attemptId: string): Promise<LogRow | undefined> {
  return conn.select().from(t.reviewLogs).where(eq(t.reviewLogs.attemptId, attemptId)).get()
}

/** Cards graded on a study day in the active epoch, from rows that are not rolled back. */
export async function gradedOn(conn: Conn, studyDay: string, epochId?: number): Promise<{ cardId: string; noteId: string }[]> {
  const epoch = epochId ?? (await activeEpochId(conn))
  // Unary `+` keeps SQLite on `review_logs_day` (study_day, rolled_back_at, card_id) instead of scanning the full epoch.
  return conn.all(sql`
    SELECT DISTINCT l.card_id AS cardId, c.note_id AS noteId
    FROM review_logs l JOIN cards c ON c.id = l.card_id
    WHERE l.study_day = ${studyDay} AND l.rolled_back_at IS NULL AND +l.epoch_id = ${epoch}
  `)
}

export async function newIntroducedOn(conn: Conn, studyDay: string, epochId?: number): Promise<Record<Track, number>> {
  const epoch = epochId ?? (await activeEpochId(conn))
  const rows = await conn.all<{ track: Track; n: number }>(sql`
    SELECT n.track, count(DISTINCT l.card_id) AS n
    FROM review_logs l JOIN cards c ON c.id = l.card_id JOIN notes n ON n.id = c.note_id
    WHERE l.study_day = ${studyDay} AND l.rolled_back_at IS NULL AND l.state = 0 AND +l.epoch_id = ${epoch}
    GROUP BY n.track
  `)
  const out = { fi: 0, en: 0 }
  for (const row of rows) out[row.track] = row.n
  return out
}

/** Average cards reviewed on the days with any reviews in the active epoch, from `since` up to `before`. */
export async function usualDailyLoad(conn: Conn, since: string, before: string, epochId?: number): Promise<number> {
  const epoch = epochId ?? (await activeEpochId(conn))
  const row = await conn.get<{ load: number | null }>(sql`
    SELECT avg(n) AS load FROM (
      SELECT count(DISTINCT card_id) AS n FROM review_logs
      WHERE study_day >= ${since} AND study_day < ${before} AND rolled_back_at IS NULL AND +epoch_id = ${epoch}
      GROUP BY study_day
    )
  `)
  return row?.load ?? 0
}

export async function recentDurations(conn: Conn, epochId?: number): Promise<number[]> {
  const epoch = epochId ?? (await activeEpochId(conn))
  const rows = await conn
    .select({ ms: t.reviewLogs.durationMs })
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.epochId, epoch), isNull(t.reviewLogs.rolledBackAt), sql`${t.reviewLogs.durationMs} > 0`))
    .orderBy(desc(t.reviewLogs.reviewedAt))
    .limit(200)
  return rows.map((r) => r.ms)
}

/**
 * "Newest" is the order of saving, which the rowid keeps (also through VACUUM, which copies in that
 * order). The clock can be set back between two grades.
 */
const saved = sql`${t.reviewLogs}.rowid`

/** The card's active-epoch reviews that are not rolled back, oldest first. */
export async function cardHistory(conn: Conn, cardId: string): Promise<LogRow[]> {
  const epochId = await activeEpochId(conn)
  return conn
    .select()
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.cardId, cardId), eq(t.reviewLogs.epochId, epochId), isNull(t.reviewLogs.rolledBackAt)))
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
  const { state: reviewed, record } = scheduler.review(toCard(card), grade, input.now)
  let state = reviewed
  // REQ-6204: disperse mature review cards (>= 4 days) away from active sibling due days.
  if (state.state === 2 && state.scheduledDays >= DISPERSION_MIN_DAYS) {
    const siblings = await conn
      .select({ dueAt: t.cards.dueAt })
      .from(t.cards)
      .where(
        and(
          eq(t.cards.noteId, card.noteId),
          ne(t.cards.id, card.id),
          eq(t.cards.state, 2),
          isNull(t.cards.deletedAt),
          isNull(t.cards.suspendedAt),
        ),
      )
    if (siblings.length > 0) {
      const siblingDays = new Set(siblings.map((s) => studyDayOf(s.dueAt)))
      state = { ...state, ...disperseSiblingDueAt(state.dueAt, state.scheduledDays, siblingDays, input.settings.maximumIntervalDays) }
    }
  }
  const epochId = await activeEpochId(conn)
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
    epochId,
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
  if (card.state === 0) {
    await markNoteIntroduced(conn, card.noteId, record.reviewedAt)
  }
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
  const epochId = await activeEpochId(conn)
  const row = await conn
    .select({ id: t.reviewLogs.id })
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.cardId, cardId), eq(t.reviewLogs.epochId, epochId), isNull(t.reviewLogs.rolledBackAt)))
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

/** The open session of that study day: the ordinary one, or with `setId` the drill of that confusion set. */
export async function openSessionOn(conn: Conn, studyDay: string, setId: string | null = null): Promise<SessionRow | undefined> {
  const row = await conn
    .select()
    .from(t.sessions)
    .where(and(isNull(t.sessions.endedAt), eq(t.sessions.studyDay, studyDay), isNull(t.sessions.collectionId), drillOf(setId)))
    .orderBy(desc(t.sessions.startedAt), desc(t.sessions.id))
    .limit(1)
    .get()
  return row && session(row)
}

/** Open scoped session for one chapter or pack on `studyDay`. */
export async function openScopedSessionOn(
  conn: Conn,
  studyDay: string,
  collectionId: string,
  practiceMode: 'scheduled' | 'cram',
  sectionIndex: number | null,
): Promise<SessionRow | undefined> {
  const sec = sectionIndex === null ? isNull(t.sessions.sectionIndex) : eq(t.sessions.sectionIndex, sectionIndex)
  const row = await conn
    .select()
    .from(t.sessions)
    .where(
      and(
        isNull(t.sessions.endedAt),
        eq(t.sessions.studyDay, studyDay),
        eq(t.sessions.collectionId, collectionId),
        eq(t.sessions.practiceMode, practiceMode),
        sec,
      ),
    )
    .orderBy(desc(t.sessions.startedAt), desc(t.sessions.id))
    .limit(1)
    .get()
  return row && session(row)
}

/** All open ordinary and contrast sessions on `studyDay`, newest first per confusion set (null key = ordinary session). */
export async function openSessionsOn(conn: Conn, studyDay: string): Promise<Map<string | null, SessionRow>> {
  const rows = await conn
    .select()
    .from(t.sessions)
    .where(and(isNull(t.sessions.endedAt), eq(t.sessions.studyDay, studyDay), isNull(t.sessions.collectionId)))
    .orderBy(desc(t.sessions.startedAt), desc(t.sessions.id))
  const out = new Map<string | null, SessionRow>()
  for (const row of rows) {
    const key = row.confusionSetId ?? null
    if (!out.has(key)) out.set(key, session(row))
  }
  return out
}

const drillOf = (setId: string | null) => (setId === null ? isNull(t.sessions.confusionSetId) : eq(t.sessions.confusionSetId, setId))

export type SessionScope = {
  collectionId?: string | null
  practiceMode?: 'scheduled' | 'cram'
  sectionIndex?: number | null
  maxNew?: number | null
}

/**
 * Starts a session with this queue, in place of the open one of its kind, so that the ordinary session,
 * each contrast drill, and each scoped chapter/pack session stay open side by side.
 */
export async function replaceSession(
  conn: Conn,
  studyDay: string,
  queue: string[],
  now: number,
  setId: string | null = null,
  idleBefore: number = now,
  scope: SessionScope = {},
): Promise<SessionRow> {
  const collectionId = scope.collectionId ?? null
  const practiceMode = scope.practiceMode ?? 'scheduled'
  const sectionIndex = scope.sectionIndex ?? null
  const maxNew = scope.maxNew ?? null
  const sameScope =
    collectionId !== null
      ? and(
          eq(t.sessions.collectionId, collectionId),
          eq(t.sessions.practiceMode, practiceMode),
          sectionIndex === null ? isNull(t.sessions.sectionIndex) : eq(t.sessions.sectionIndex, sectionIndex),
        )
      : and(isNull(t.sessions.collectionId), drillOf(setId))
  const stale = and(ne(t.sessions.studyDay, studyDay), lt(t.sessions.lastActiveAt, idleBefore))
  await conn.update(t.sessions).set({ endedAt: now }).where(and(isNull(t.sessions.endedAt), or(sameScope, stale)))
  const row = {
    id: uuidv7(),
    kind: 'study' as const,
    studyDay,
    position: 0,
    startedAt: now,
    lastActiveAt: now,
    endedAt: null,
    pinnedCardId: null,
    confusionSetId: setId,
    collectionId,
    practiceMode,
    sectionIndex,
    maxNew,
  }
  await conn.insert(t.sessions).values({ ...row, queue: writeJson(SessionQueue, queue) })
  return { ...row, queue }
}

// ---- scoped collections, bury & practice_logs (Phase 8.2) ----

export async function getCollectionSummary(conn: Conn, collectionId: string) {
  return conn
    .select({
      id: t.collections.id,
      title: t.collections.title,
      kind: t.collections.kind,
      track: t.collections.track,
      startedAt: t.collections.startedAt,
      body: t.collections.body,
    })
    .from(t.collections)
    .where(eq(t.collections.id, collectionId))
    .get()
}

export async function markCollectionStarted(conn: Conn, collectionId: string, now: number): Promise<void> {
  await conn
    .update(t.collections)
    .set({ startedAt: now })
    .where(and(eq(t.collections.id, collectionId), isNull(t.collections.startedAt)))
}

/** Buries an active card (and optionally active siblings of its note) until `untilDay` without changing FSRS state or suspension (R8.2.4). */
export async function buryCards(conn: Conn, card: Pick<CardRow, 'id' | 'noteId'>, untilDay: StudyDay, siblings: boolean): Promise<number> {
  const target = siblings ? eq(t.cards.noteId, card.noteId) : eq(t.cards.id, card.id)
  const res = await conn
    .update(t.cards)
    .set({ buriedUntilDay: untilDay })
    .where(and(target, isNull(t.cards.deletedAt), isNull(t.cards.suspendedAt)))
  return res.rowsAffected
}

/** Cards in `collectionId` with active-epoch lapses or slips since `since` (R8.2.3). */
export async function recentLapseCardIds(conn: Conn, collectionId: string, since: number): Promise<Set<string>> {
  const epochId = await activeEpochId(conn)
  const rows = await conn.all<{ id: string }>(sql`
    SELECT DISTINCT l.card_id AS id
    FROM review_logs l
    JOIN cards c ON c.id = l.card_id
    JOIN collection_notes cn ON cn.note_id = c.note_id
    WHERE cn.collection_id = ${collectionId}
      AND l.epoch_id = ${epochId}
      AND l.rolled_back_at IS NULL
      AND (l.rating = 1 OR l.slip = 1)
      AND l.reviewed_at >= ${since}
  `)
  return new Set(rows.map((r) => r.id))
}

export async function practiceLogByAttempt(conn: Conn, attemptId: string): Promise<PracticeLogRow | undefined> {
  return conn.select().from(t.practiceLogs).where(eq(t.practiceLogs.attemptId, attemptId)).get()
}

export async function latestPracticeLog(conn: Conn, sessionId: string): Promise<PracticeLogRow | undefined> {
  return conn
    .select()
    .from(t.practiceLogs)
    .where(and(eq(t.practiceLogs.sessionId, sessionId), isNull(t.practiceLogs.rolledBackAt)))
    .orderBy(desc(sql`${t.practiceLogs}.rowid`))
    .limit(1)
    .get()
}

export async function practiceCountInSession(conn: Conn, sessionId: string): Promise<number> {
  const row = await conn.get<{ n: number }>(
    sql`SELECT count(*) AS n FROM practice_logs WHERE session_id = ${sessionId} AND rolled_back_at IS NULL`,
  )
  return row?.n ?? 0
}

export async function savePracticeLog(
  conn: Conn,
  input: {
    cardId: string
    sessionId: string | null
    attemptId: string
    collectionId: string | null
    reason: string
    rating: Grade
    reviewedAt: number
    studyDay: StudyDay
    durationMs: number
    answerText: string | null
  },
): Promise<void> {
  const epochId = await activeEpochId(conn)
  await conn.insert(t.practiceLogs).values({
    id: uuidv7(),
    cardId: input.cardId,
    sessionId: input.sessionId,
    attemptId: input.attemptId,
    collectionId: input.collectionId,
    reason: input.reason,
    rating: input.rating,
    reviewedAt: input.reviewedAt,
    studyDay: input.studyDay,
    durationMs: input.durationMs,
    answerText: input.answerText,
    epochId,
    rolledBackAt: null,
  })
}

export async function undoPracticeLog(conn: Conn, logId: string, now: number): Promise<void> {
  await conn.update(t.practiceLogs).set({ rolledBackAt: now }).where(eq(t.practiceLogs.id, logId))
}

export async function updateSession(
  conn: Conn,
  id: string,
  change: Partial<Pick<SessionRow, 'position' | 'lastActiveAt' | 'endedAt' | 'pinnedCardId' | 'queue'>>,
): Promise<void> {
  const { queue, ...rest } = change
  const set = queue === undefined ? rest : { ...rest, queue: writeJson(SessionQueue, queue) }
  await conn.update(t.sessions).set(set).where(eq(t.sessions.id, id))
}

/**
 * A queue entry with this mark is a card that left its session without a grade, because it could not
 * be played. It waits for another day, so no queue of the same study day takes it up again.
 */
export const SET_ASIDE = '!'

export async function setAsideOn(conn: Conn, studyDay: string): Promise<Set<string>> {
  const rows = await conn.all<{ id: string }>(sql`
    SELECT substr(q.value, 2) AS id FROM sessions s, json_each(s.queue) q
    WHERE s.study_day = ${studyDay} AND instr(s.queue, ${`"${SET_ASIDE}`}) > 0 AND substr(q.value, 1, 1) = ${SET_ASIDE}
  `)
  return new Set(rows.map((r) => r.id))
}

// ---- confusion sets ----

/** A note of a confusion set, under the chapter it belongs to it by. */
export type SetNote = { setId: string; noteId: string; chapterId: string; chapter: string; position: number }

/** Members that are chapters bring their notes; a member that is a note goes by the chapters it is in. */
export async function setNotes(conn: Conn, only?: { setId: string; noteId: string }): Promise<SetNote[]> {
  const where = only ? sql`AND m.set_id = ${only.setId} AND cn.note_id = ${only.noteId}` : sql``
  const row = await conn.get<{ rows: string }>(sql`SELECT json_group_array(json_array(set_id, note_id, id, title, position)) AS rows FROM (
          SELECT m.set_id, cn.note_id, col.id, col.title, col.position
          FROM confusion_members m JOIN collection_notes cn ON cn.collection_id = m.collection_id
          JOIN collections col ON col.id = cn.collection_id WHERE 1 ${where}
          UNION ALL
          SELECT m.set_id, cn.note_id, col.id, col.title, col.position
          FROM confusion_members m JOIN collection_notes cn ON cn.note_id = m.note_id
          JOIN collections col ON col.id = cn.collection_id WHERE 1 ${where}
        )`)
  const values = JSON.parse(row?.rows ?? '[]') as [string, string, string, string, number][]
  const rows = new Array<SetNote>(values.length)
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as [string, string, string, string, number]
    rows[i] = { setId: v[0], noteId: v[1], chapterId: v[2], chapter: v[3], position: v[4] }
  }
  return rows.sort((a, b) => a.position - b.position || (a.chapterId < b.chapterId ? -1 : a.chapterId > b.chapterId ? 1 : 0))
}

export const confusionSets = (conn: Conn) => conn.select().from(t.confusionSets).orderBy(t.confusionSets.title, t.confusionSets.id)

export const confusionMemberRows = (conn: Conn) =>
  conn
    .select({ setId: t.confusionMembers.setId, collectionId: t.confusionMembers.collectionId, noteId: t.confusionMembers.noteId })
    .from(t.confusionMembers)

export const collectionOrder = (conn: Conn) =>
  conn.select({ id: t.collections.id, position: t.collections.position }).from(t.collections)

/** Extra collection memberships for notes that appear in more than one collection. */
export async function multiNoteCollections(conn: Conn): Promise<{ noteId: string; collectionId: string }[]> {
  return conn.all<{ noteId: string; collectionId: string }>(sql`
    SELECT cn.note_id AS noteId, cn.collection_id AS collectionId
    FROM collection_notes cn
    WHERE cn.note_id IN (SELECT note_id FROM collection_notes GROUP BY note_id HAVING count(*) > 1)
  `)
}

/** Sets of which a drill has ever been started. */
export async function drilledSets(conn: Conn): Promise<Set<string>> {
  const rows = await conn.all<{ id: string }>(sql`SELECT DISTINCT confusion_set_id AS id FROM sessions WHERE confusion_set_id IS NOT NULL`)
  return new Set(rows.map((r) => r.id))
}

/** The session of the card's newest grade in the active epoch that is not rolled back. */
export async function newestCardSession(conn: Conn, cardId: string): Promise<string | null> {
  const epochId = await activeEpochId(conn)
  const row = await conn
    .select({ id: t.reviewLogs.sessionId })
    .from(t.reviewLogs)
    .where(and(eq(t.reviewLogs.cardId, cardId), eq(t.reviewLogs.epochId, epochId), isNull(t.reviewLogs.rolledBackAt)))
    .orderBy(desc(saved))
    .limit(1)
    .get()
  return row?.id ?? null
}

/** Every card of a note that is not deleted, in its place order. */
export async function noteCards(conn: Conn, noteId: string): Promise<CardRow[]> {
  return conn
    .select()
    .from(t.cards)
    .where(and(eq(t.cards.noteId, noteId), isNull(t.cards.deletedAt)))
    .orderBy(t.cards.place, t.cards.id)
}

// ---- remediations and leeches ----

export type RemediationRow = typeof t.remediations.$inferSelect

export async function remediationFor(conn: Conn, reviewLogId: string): Promise<RemediationRow | undefined> {
  return conn.select().from(t.remediations).where(eq(t.remediations.reviewLogId, reviewLogId)).get()
}

/** One row for each review log row: made, or changed. */
export async function saveRemediation(
  conn: Conn,
  reviewLogId: string,
  change: Partial<Pick<RemediationRow, 'cause' | 'errorKind' | 'retryText' | 'retryOk' | 'skipped'>>,
): Promise<void> {
  const row = await remediationFor(conn, reviewLogId)
  if (row) await conn.update(t.remediations).set(change).where(eq(t.remediations.id, row.id))
  else await conn.insert(t.remediations).values({ ...change, id: uuidv7(), reviewLogId })
}

/** The supplied chapter an item belongs to, with its text. */
export async function chapterOfNote(conn: Conn, noteId: string): Promise<{ id: string; body: string; item: string } | undefined> {
  const rows = await conn.all<{ id: string; body: string; item: string }>(sql`
    SELECT c.id, c.body, n.content_key AS item
    FROM notes n JOIN collection_notes cn ON cn.note_id = n.id JOIN collections c ON c.id = cn.collection_id
    WHERE n.id = ${noteId} AND n.content_key IS NOT NULL AND c.kind = 'chapter' AND c.content_key IS NOT NULL AND c.body IS NOT NULL
    ORDER BY c.position, c.id LIMIT 1
  `)
  return rows[0]
}

/** The misses of these items since a moment, in the active epoch: no undone grades, and nothing called a slip. */
export async function ruleMisses(conn: Conn, items: readonly string[], since: number): Promise<{ cardId: string }[]> {
  const epochId = await activeEpochId(conn)
  return conn.all(sql`
    SELECT l.card_id AS cardId
    FROM review_logs l JOIN cards c ON c.id = l.card_id JOIN notes n ON n.id = c.note_id
    WHERE n.content_key IN (SELECT value FROM json_each(${JSON.stringify(items)})) AND l.epoch_id = ${epochId}
      AND l.rating = 1 AND l.rolled_back_at IS NULL AND l.reviewed_at >= ${since}
      AND NOT EXISTS (SELECT 1 FROM remediations r WHERE r.review_log_id = l.id AND r.cause = 'slip')
  `)
}

/** Typed cards of these items that rest until after `until`, with every other card of their item. Furthest away first. */
export async function restingCards(conn: Conn, items: readonly string[], until: number, limit: number): Promise<{ id: string; prompt: string; answer: string }[]> {
  return conn.all(sql`
    SELECT c.id, c.prompt, c.answer
    FROM cards c JOIN notes n ON n.id = c.note_id
    WHERE n.content_key IN (SELECT value FROM json_each(${JSON.stringify(items)})) AND n.deleted_at IS NULL
      AND c.mode = 'typed' AND c.suspended_at IS NULL AND c.deleted_at IS NULL
      AND json_extract(c.prompt, '$.options') IS NULL AND instr(json_extract(c.prompt, '$.text'), '___') > 0
      AND NOT EXISTS (
        SELECT 1 FROM cards s WHERE s.note_id = c.note_id AND s.suspended_at IS NULL AND s.deleted_at IS NULL AND (s.state <> 2 OR s.due_at <= ${until})
      )
    ORDER BY c.due_at DESC, c.id LIMIT ${limit}
  `)
}

/** Cards flagged as leeches that the study view could show: suspending one deals with it. */
export async function leechIds(conn: Conn): Promise<string[]> {
  const rows = await conn.all<{ id: string }>(sql`
    SELECT c.id FROM cards c JOIN notes n ON n.id = c.note_id
    WHERE c.leech_at IS NOT NULL AND c.suspended_at IS NULL AND c.deleted_at IS NULL AND n.deleted_at IS NULL AND ${studied}
    ORDER BY c.misses DESC, c.leech_at, c.id
  `)
  return rows.map((r) => r.id)
}

export async function leechCount(conn: Conn): Promise<number> {
  const row = await conn.get<{ n: number }>(sql`
    SELECT count(*) AS n FROM cards c JOIN notes n ON n.id = c.note_id
    WHERE c.leech_at IS NOT NULL AND c.suspended_at IS NULL AND c.deleted_at IS NULL AND n.deleted_at IS NULL AND ${studied}
  `)
  return row?.n ?? 0
}

/** The newest answers that were wrong, newest first. */
export async function wrongAnswers(conn: Conn, cardId: string, limit: number): Promise<string[]> {
  const rows = await conn
    .select({ text: t.reviewLogs.answerText })
    .from(t.reviewLogs)
    .where(
      and(
        eq(t.reviewLogs.cardId, cardId),
        isNull(t.reviewLogs.rolledBackAt),
        sql`(${t.reviewLogs.rating} = 1 OR ${t.reviewLogs.slip} = 1) AND trim(coalesce(${t.reviewLogs.answerText}, '')) <> ''`,
      ),
    )
    .orderBy(desc(saved))
    .limit(limit)
  return rows.flatMap((r) => (r.text === null ? [] : [r.text]))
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
