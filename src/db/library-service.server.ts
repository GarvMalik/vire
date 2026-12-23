/**
 * The database side of `LibraryApi` (src/lib/shared/library.ts). Each function takes the database, the
 * input and the current time, and returns expected failures as values.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now), used or not */
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm'
import type { z } from 'zod'
import { CardAnswer, CardPrompt, type Cefr, type Track } from '../lib/shared/card'
import { ChapterBody, type Domain, type NoteKind, type ReviewStatus } from '../lib/shared/content'
import {
  ChooseVersionInput,
  IdInput,
  ListNotesInput,
  MarkDoubtInput,
  PAGE_SIZE,
  StartCollectionInput,
  type ChapterView,
  type CollectionSummary,
  type DoubtfulHit,
  type NoteHit,
  type NoteList,
  type NoteView,
} from '../lib/shared/library'
import { fail, ok, type Result } from '../lib/shared/result'
import type { SchedulerState } from '../lib/shared/scheduling'
import type { Scheduler } from '../lib/srs/scheduler'
import { stageOf } from '../lib/srs/stage'
import { applyPending } from './content.server'
import { NoteData, PackBody, PendingUpdate, readJson } from './json.server'
import type { Db } from './open.server'
import * as repo from './repo.server'
import { badInput, guard as guardFor, schedulerFor } from './service.server'
import * as t from './schema'

const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => guardFor('library service', work)
const noCollection = () => fail('not_found', 'That chapter or deck does not exist.')
const noNote = () => fail('not_found', 'That item is no longer there.')

// ---- collections ----

type CardStanding = Pick<SchedulerState, 'state' | 'stability' | 'stabilityFast' | 'difficulty'> & {
  collectionId: string
  successDays: number
  firstRating: number | null
}

const isSettled = (scheduler: Scheduler, c: CardStanding): boolean => {
  if (c.state === 0) return false
  const state = { ...c, scheduleStatus: '', dueAt: 0, lastReviewAt: null, reps: 0, lapses: 0, scheduledDays: 0, learningStep: 0 }
  return stageOf({ state: c.state, s90: scheduler.s90(state), successDays: c.successDays, firstRating: c.firstRating }) === 'settled'
}

/** All chapters and decks in order, or the one with `id`, with its settled and total cards. */
async function summaries(conn: repo.Conn, id?: string): Promise<(CollectionSummary & { body: string | null })[]> {
  const rows = await conn
    .select()
    .from(t.collections)
    .where(id === undefined ? undefined : eq(t.collections.id, id))
    .orderBy(t.collections.position, t.collections.title, t.collections.id)
  const one = id === undefined ? sql`` : sql`AND cn.collection_id = ${id}`
  const cards = await repo.packed<CardStanding>(
    conn,
    sql`SELECT json_group_array(json_array(cn.collection_id, c.state, c.stability, c.stability_fast, c.difficulty, c.success_days, c.first_rating)) AS rows
        FROM collection_notes cn JOIN notes n ON n.id = cn.note_id JOIN cards c ON c.note_id = n.id
        WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL AND n.deleted_at IS NULL AND ${repo.studied} ${one}`,
    ['collectionId', 'state', 'stability', 'stabilityFast', 'difficulty', 'successDays', 'firstRating'],
  )
  const { scheduler } = await schedulerFor(conn)
  const counts = new Map<string, { settled: number; total: number }>()
  for (const card of cards) {
    const count = counts.get(card.collectionId) ?? { settled: 0, total: 0 }
    count.total++
    if (isSettled(scheduler, card)) count.settled++
    counts.set(card.collectionId, count)
  }
  return rows.map((r) => ({
    id: r.id,
    key: r.contentKey,
    kind: r.kind,
    track: r.track,
    domain: r.domain as Domain | null,
    title: r.title,
    cefr: r.cefr as Cefr | null,
    started: r.startedAt !== null,
    ...(counts.get(r.id) ?? { settled: 0, total: 0 }),
    body: r.body,
  }))
}

const summary = ({ body: _body, ...rest }: CollectionSummary & { body: string | null }): CollectionSummary => rest

export function listCollections(db: Db, _input: unknown, _now: number): Promise<Result<CollectionSummary[]>> {
  return guard(async () => ok((await summaries(db.orm)).map(summary)))
}

export function getChapter(db: Db, input: { id: string }, _now: number): Promise<Result<ChapterView>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const [found] = await summaries(db.orm, parsed.data.id)
    if (!found) return noCollection()
    const body = found.body === null || found.kind === 'deck' ? null : readJson(ChapterBody, found.body)
    const intro = found.body === null || found.kind === 'chapter' ? null : readJson(PackBody, found.body).intro
    const related: ChapterView['related'] = []
    for (const { key } of body?.confusedWith ?? []) {
      const other = await db.orm
        .select({ id: t.collections.id, title: t.collections.title })
        .from(t.collections)
        .where(eq(t.collections.contentKey, key))
        .get()
      if (other) related.push({ key, ...other })
    }
    const notes = await hits(
      db.orm,
      sql`FROM collection_notes cn JOIN notes n ON n.id = cn.note_id WHERE cn.collection_id = ${found.id} AND n.deleted_at IS NULL ORDER BY cn.position, n.id`,
    )
    return ok({ ...summary(found), body, intro, related, notes: notes.map(toHit) })
  })
}

/** Stopping holds back only the new cards; what has been seen stays in review (REQ-024). */
export function startCollection(db: Db, input: { id: string; started: boolean }, now: number): Promise<Result<CollectionSummary>> {
  return guard(async () => {
    const parsed = StartCollectionInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, started } = parsed.data
    await db.write(now, () =>
      db.orm
        .update(t.collections)
        .set({ startedAt: started ? sql`coalesce(${t.collections.startedAt}, ${now})` : null })
        .where(eq(t.collections.id, id)),
    )
    const [found] = await summaries(db.orm, id)
    return found ? ok(summary(found)) : noCollection()
  })
}

// ---- notes ----

type HitRow = {
  id: string
  track: Track
  kind: NoteKind
  lemma: string
  gloss: string | null
  cefr: Cefr | null
  reviewStatus: ReviewStatus
  doubtful: number
  doubtNote: string | null
  authorDoubt: string | null
}

/** `from` is everything from FROM on, with `notes` as `n`. */
const hits = (conn: repo.Conn, from: SQL): Promise<HitRow[]> =>
  conn.all<HitRow>(sql`
    SELECT n.id, n.track, n.kind, n.lemma, json_extract(n.data, '$.gloss') AS gloss, n.cefr,
           n.review_status AS reviewStatus, n.doubt_note IS NOT NULL AS doubtful, n.doubt_note AS doubtNote,
           CASE WHEN n.origin = 'supplied' THEN n.author_doubt END AS authorDoubt
    ${from}
  `)

const toHit = ({ doubtNote: _doubtNote, authorDoubt: _authorDoubt, doubtful, ...rest }: HitRow): NoteHit => ({ ...rest, doubtful: doubtful === 1 })

/** The notes of `ids` that are there, in the order of `ids`. */
export const noteHits = async (conn: repo.Conn, ids: readonly string[]): Promise<NoteHit[]> => (await filtered(conn, ids, null, null)).map(toHit)

/** The notes of `ids`, in their order, that are there and pass the filters. */
function filtered(conn: repo.Conn, ids: readonly string[], track: Track | null, collectionId: string | null): Promise<HitRow[]> {
  const inTrack = track === null ? sql`` : sql`AND n.track = ${track}`
  const inCollection =
    collectionId === null ? sql`` : sql`AND EXISTS (SELECT 1 FROM collection_notes cn WHERE cn.note_id = n.id AND cn.collection_id = ${collectionId})`
  return hits(
    conn,
    sql`FROM json_each(${JSON.stringify(ids)}) q CROSS JOIN notes n ON n.id = q.value
        WHERE n.deleted_at IS NULL ${inTrack} ${inCollection} ORDER BY q.key`,
  )
}

const matching = async (conn: repo.Conn, table: 'search_words' | 'search_parts', match: string): Promise<string[]> => {
  const index = sql.raw(table)
  const rows = await conn.all<{ id: string }>(
    sql`SELECT note_id AS id FROM ${index} WHERE ${index} MATCH ${match} ORDER BY bm25(${index}, 0.0, 10.0, 1.0)`,
  )
  return rows.map((r) => r.id)
}

/** What the user typed, as a string that FTS5 reads as text and never as syntax. */
const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`
const fold = (text: string): string => text.toLowerCase().replaceAll('ä', 'a').replaceAll('ö', 'o')
/** SQLite's lower() knows ASCII only, so Ä and Ö are replaced by name. */
const folded = sql.raw(
  `replace(replace(replace(replace(lower(n.lemma || ' ' || coalesce(json_extract(n.data, '$.text'), '') || ' ' || coalesce(json_extract(n.data, '$.gloss'), '')), 'Ä', 'a'), 'Ö', 'o'), 'ä', 'a'), 'ö', 'o')`,
)

/**
 * Words with prefixes, then parts of words; if neither finds anything, again with ä as a and ö as o
 * (architecture.md section 7).
 */
async function search(
  conn: repo.Conn,
  query: string,
  track: Track | null,
  collectionId: string | null,
): Promise<{ rows: HitRow[]; folded: boolean }> {
  const text = query.normalize('NFC').replaceAll('\0', ' ')
  const tokens = text.split(/\s+/u).filter((token) => /[\p{L}\p{N}]/u.test(token))
  if (tokens.length === 0) return { rows: [], folded: false }

  const ids = new Set(await matching(conn, 'search_words', tokens.map((t) => `${quoted(t)}*`).join(' ')))
  // The trigram index cannot look for fewer than three characters.
  if (tokens.every((token) => [...token].length >= 3))
    for (const id of await matching(conn, 'search_parts', tokens.map(quoted).join(' '))) ids.add(id)

  const exact = await filtered(conn, [...ids], track, collectionId)
  if (exact.length > 0) {
    const wanted = text.toLowerCase()
    const same = (row: HitRow) => Number(row.lemma.toLowerCase() === wanted)
    return { rows: exact.sort((a, b) => same(b) - same(a)), folded: false }
  }

  const conditions = tokens.map((token) => {
    const bare = fold(token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    return sql`${folded} LIKE ${`%${bare.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`
  })
  const loose = await conn.all<{ id: string }>(
    sql`SELECT n.id FROM notes n WHERE n.deleted_at IS NULL AND ${sql.join(conditions, sql` AND `)} ORDER BY length(n.lemma), n.lemma, n.id`,
  )
  const rows = await filtered(conn, loose.map((r) => r.id), track, collectionId)
  return { rows, folded: rows.length > 0 }
}

export function listNotes(db: Db, input: z.input<typeof ListNotesInput>, _now: number): Promise<Result<NoteList>> {
  return guard(async () => {
    const parsed = ListNotesInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { track, collectionId, query, offset } = parsed.data
    const page = (rows: HitRow[]) => rows.slice(offset, offset + PAGE_SIZE).map(toHit)

    if (query !== '') {
      const found = await search(db.orm, query, track, collectionId)
      return ok({ hits: page(found.rows), total: found.rows.length, folded: found.folded })
    }
    const inTrack = track === null ? sql`` : sql`AND n.track = ${track}`
    const from =
      collectionId === null
        ? sql`FROM notes n WHERE n.deleted_at IS NULL ${inTrack}`
        : sql`FROM collection_notes cn JOIN notes n ON n.id = cn.note_id WHERE cn.collection_id = ${collectionId} AND n.deleted_at IS NULL ${inTrack}`
    const order = collectionId === null ? sql`n.lemma COLLATE NOCASE, n.id` : sql`cn.position, n.id`
    const total = (await db.orm.get<{ n: number }>(sql`SELECT count(*) AS n ${from}`))?.n ?? 0
    const rows = await hits(db.orm, sql`${from} ORDER BY ${order} LIMIT ${PAGE_SIZE} OFFSET ${offset}`)
    return ok({ hits: rows.map(toHit), total, folded: false })
  })
}

/** A note with its cards, or undefined if it is not there. */
export async function noteView(conn: repo.Conn, id: string): Promise<NoteView | undefined> {
  const note = await conn
    .select()
    .from(t.notes)
    .where(and(eq(t.notes.id, id), isNull(t.notes.deletedAt)))
    .get()
  if (!note) return undefined
  const data = readJson(NoteData, note.data)
  const cards = await conn
    .select()
    .from(t.cards)
    .where(and(eq(t.cards.noteId, id), isNull(t.cards.deletedAt)))
    .orderBy(t.cards.place, t.cards.id)
  const collections = await conn
    .select({ id: t.collections.id, title: t.collections.title })
    .from(t.collectionNotes)
    .innerJoin(t.collections, eq(t.collections.id, t.collectionNotes.collectionId))
    .where(eq(t.collectionNotes.noteId, id))
    .orderBy(t.collections.position, t.collections.id)
  const pending = note.pendingUpdate === null ? null : readJson(PendingUpdate, note.pendingUpdate)
  return {
    id: note.id,
    track: note.track,
    kind: note.kind,
    lemma: note.lemma,
    gloss: data.gloss,
    cefr: note.cefr as Cefr | null,
    reviewStatus: note.reviewStatus,
    doubtful: note.doubtNote !== null,
    pos: note.pos,
    origin: note.origin,
    detail: data.detail,
    cards: cards.map((c) => ({
      id: c.id,
      version: c.version,
      suspended: c.suspendedAt !== null,
      mode: c.mode,
      prompt: readJson(CardPrompt, c.prompt),
      answer: readJson(CardAnswer, c.answer),
    })),
    collections,
    source: note.source,
    licence: note.licence,
    authorDoubt: note.authorDoubt,
    doubtNote: note.doubtNote,
    edited: note.editedAt !== null,
    update: pending && { lemma: pending.lemma, gloss: pending.gloss, detail: pending.detail, cards: pending.cards },
  }
}

const viewOf = async (conn: repo.Conn, id: string): Promise<Result<NoteView>> => {
  const view = await noteView(conn, id)
  return view ? ok(view) : noNote()
}

export function getNote(db: Db, input: { id: string }, _now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    return parsed.success ? viewOf(db.orm, parsed.data.id) : badInput()
  })
}

/** The user's own mark (REQ-022). It is not an edit, so content updates still apply. */
export function markDoubt(db: Db, input: z.input<typeof MarkDoubtInput>, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = MarkDoubtInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, note } = parsed.data
    await db.write(now, () => db.orm.update(t.notes).set({ doubtNote: note }).where(and(eq(t.notes.id, id), isNull(t.notes.deletedAt))))
    return viewOf(db.orm, id)
  })
}

export function listDoubtful(db: Db, _input: unknown, _now: number): Promise<Result<DoubtfulHit[]>> {
  return guard(async () => {
    const rows = await hits(db.orm, sql`FROM notes n WHERE (n.doubt_note IS NOT NULL OR (n.author_doubt IS NOT NULL AND n.origin = 'supplied')) AND n.deleted_at IS NULL ORDER BY n.lemma COLLATE NOCASE, n.id`)
    return ok(rows.map((row) => ({ ...toHit(row), doubtNote: row.doubtNote, authorDoubt: row.authorDoubt })))
  })
}

/**
 * `mine` drops the waiting supplied version; `supplied` puts it in place of the user's edit. Sending
 * the same choice again changes nothing.
 */
export function chooseVersion(db: Db, input: z.input<typeof ChooseVersionInput>, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = ChooseVersionInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, keep } = parsed.data
    const { scheduler } = await schedulerFor(db.orm)
    await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        if (keep === 'supplied') await applyPending(tx, id, scheduler.newState(now), now)
        else await tx.update(t.notes).set({ pendingUpdate: null }).where(eq(t.notes.id, id))
      }),
    )
    return viewOf(db.orm, id)
  })
}
