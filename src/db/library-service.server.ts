/**
 * The database side of `LibraryApi` (src/lib/shared/library.ts). Each function takes the database, the
 * input and the current time, and returns expected failures as values.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now), used or not */
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { z } from 'zod'
import { CardAnswer, CardPrompt, type Cefr, type Track } from '../lib/shared/card'
import { ChapterBody, type Domain, type NoteDetail, type NoteKind, type ReviewStatus } from '../lib/shared/content'
import {
  AddCardInput,
  ChooseVersionInput,
  CreateCollectionInput,
  EditNoteInput,
  IdInput,
  ListNotesInput,
  MarkDoubtInput,
  MembershipInput,
  SaveSetInput,
  UpdateCollectionInput,
  PAGE_SIZE,
  StartCollectionInput,
  type ChapterView,
  type CollectionSummary,
  type DeleteCollectionResult,
  type DeleteNoteResult,
  type Filters,
  type ConfusionSetView,
  type DoubtfulHit,
  type NoteHit,
  type NoteList,
  type NoteView,
  type PackView,
} from '../lib/shared/library'
import { followEdit } from '../lib/shared/follow'
import type { Exercise } from '../lib/shared/practice'
import { fail, ok, type Result } from '../lib/shared/result'
import type { SchedulerState } from '../lib/shared/scheduling'
import type { Scheduler } from '../lib/srs/scheduler'
import { stageOf } from '../lib/srs/stage'
import { applyPending } from './content.server'
import { NoteData, noteData, PackBody, PendingUpdate, readJson, writeJson } from './json.server'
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

/** On `n`: marked by the user, or supplied by an author who was not sure. The page of doubtful items lists the same. */
const inDoubt = sql`(n.doubt_note IS NOT NULL OR (n.author_doubt IS NOT NULL AND n.origin = 'supplied'))`
/** On `n`: nobody has read it, and nobody has a question about it either (R7.2.4). */
const unread = sql`(n.review_status = 'needs-review' AND NOT ${inDoubt})`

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
  const seen = new Map(
    (
      await conn.all<{ id: string; seenAt: number }>(sql`
        SELECT cn.collection_id AS id, max(c.last_review_at) AS seenAt
        FROM collection_notes cn JOIN notes n ON n.id = cn.note_id JOIN cards c ON c.note_id = n.id
        WHERE c.last_review_at IS NOT NULL AND c.deleted_at IS NULL AND n.deleted_at IS NULL ${one}
        GROUP BY cn.collection_id`)
    ).map((r) => [r.id, r.seenAt]),
  )
  const reading = new Map(
    (
      await conn.all<{ id: string; unread: number; inDoubt: number }>(sql`
        SELECT cn.collection_id AS id, sum(${unread}) AS unread, sum(${inDoubt}) AS inDoubt
        FROM collection_notes cn JOIN notes n ON n.id = cn.note_id
        WHERE n.deleted_at IS NULL ${one}
        GROUP BY cn.collection_id`)
    ).map(({ id, ...count }) => [id, count]),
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
    seenAt: seen.get(r.id) ?? null,
    ...(reading.get(r.id) ?? { unread: 0, inDoubt: 0 }),
    body: r.body,
  }))
}

const summary = ({ body: _body, ...rest }: CollectionSummary & { body: string | null }): CollectionSummary => rest

export function listCollections(db: Db, _input: unknown, _now: number): Promise<Result<CollectionSummary[]>> {
  return guard(async () => ok((await summaries(db.orm)).map(summary)))
}

export function getPack(db: Db, input: { id: string }, _now: number): Promise<Result<PackView>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const [found] = await summaries(db.orm, parsed.data.id)
    if (!found) return noCollection()
    const schema = found.key === null ? OwnChapterBody : ChapterBody
    const body = found.body === null || found.kind === 'deck' ? null : readJson(schema, found.body)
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
    return ok({ ...summary(found), body, intro, related })
  })
}

export async function getChapter(db: Db, input: { id: string }, now: number): Promise<Result<ChapterView>> {
  const pack = await getPack(db, input, now)
  if (!pack.ok) return pack
  return guard(async () => {
    const notes = await hits(
      db.orm,
      sql`FROM collection_notes cn JOIN notes n ON n.id = cn.note_id WHERE cn.collection_id = ${pack.data.id} AND n.deleted_at IS NULL ORDER BY cn.position, n.id`,
    )
    return ok({ ...pack.data, notes: notes.map(toHit) })
  })
}

/** One exercise of a chapter (REQ-035), for its answer to be checked. */
export async function getExercise(db: Db, chapterId: string, slug: string): Promise<Result<Exercise>> {
  const chapter = await getPack(db, { id: chapterId }, 0)
  if (!chapter.ok) return chapter
  const found = chapter.data.body?.sections.flatMap((s) => s.exercises ?? []).find((e) => e.slug === slug)
  return found ? ok(found) : fail('not_found', 'That exercise is no longer there.')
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

// ---- the user's own chapters and decks (REQ-012) ----

/** A chapter of the user's own has its idea and no sections, which a supplied chapter must have. */
export const OwnChapterBody = ChapterBody.extend({ sections: z.array(ChapterBody.shape.sections.element).max(8) })

const ownBody = (kind: 'chapter' | 'deck', text: string | null): string | null => {
  if (!text) return null
  return kind === 'deck' ? writeJson(PackBody, { intro: text }) : writeJson(OwnChapterBody, { idea: text, sections: [], confusedWith: [] })
}

const summaryOf = async (conn: repo.Conn, id: string): Promise<Result<CollectionSummary>> => {
  const [found] = await summaries(conn, id)
  return found ? ok(summary(found)) : noCollection()
}

/** Made at the end of the order, and started from birth. */
export function createCollection(db: Db, input: z.input<typeof CreateCollectionInput>, now: number): Promise<Result<CollectionSummary>> {
  return guard(async () => {
    const parsed = CreateCollectionInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { kind, track, title, cefr, text } = parsed.data
    const id = uuidv7()
    await db.write(now, () =>
      db.orm.run(sql`
        INSERT INTO collections (id, kind, track, title, cefr, body, origin, started_at, position)
        SELECT ${id}, ${kind}, ${track}, ${title}, ${cefr}, ${ownBody(kind, text)}, 'user', ${now}, coalesce(max(position), 0) + 1 FROM collections
      `),
    )
    return summaryOf(db.orm, id)
  })
}

export function updateCollection(db: Db, input: z.input<typeof UpdateCollectionInput>, now: number): Promise<Result<CollectionSummary>> {
  return guard(async () => {
    const parsed = UpdateCollectionInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, title, cefr, text } = parsed.data
    const refused = await db.write(now, async () => {
      const found = await db.orm.select().from(t.collections).where(eq(t.collections.id, id)).get()
      if (!found) return noCollection()
      if (found.origin !== 'user') return fail('invalid', 'Supplied chapters and decks cannot be renamed.')
      await db.orm
        .update(t.collections)
        .set({ title, cefr, body: ownBody(found.kind, text), editedAt: now })
        .where(eq(t.collections.id, id))
      return null
    })
    return refused ?? summaryOf(db.orm, id)
  })
}

/**
 * Puts a note in a chapter or deck, or takes it out. A supplied note's place among the supplied
 * chapters follows the content, which the next update would put back, so that is refused.
 */
export function setMembership(db: Db, input: z.input<typeof MembershipInput>, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = MembershipInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { noteId, collectionId, member } = parsed.data
    const refused = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const note = await tx
          .select()
          .from(t.notes)
          .where(and(eq(t.notes.id, noteId), isNull(t.notes.deletedAt)))
          .get()
        if (!note) return noNote()
        const collection = await tx.select().from(t.collections).where(eq(t.collections.id, collectionId)).get()
        if (!collection) return noCollection()
        const held = await tx.select().from(t.collectionNotes).where(eq(t.collectionNotes.noteId, noteId))
        if (held.some((m) => m.collectionId === collectionId) === member) return null
        if (note.contentKey !== null && collection.contentKey !== null)
          return fail('invalid', 'A supplied item stays in the supplied chapters it came in. Use a chapter or deck of your own.')
        if (member) {
          if (note.track !== collection.track) return fail('invalid', 'The item and the chapter or deck are in different languages.')
          await tx.run(sql`
            INSERT INTO collection_notes (collection_id, note_id, position)
            SELECT ${collectionId}, ${noteId}, coalesce(max(position), -1) + 1 FROM collection_notes WHERE collection_id = ${collectionId}
          `)
        } else {
          if (held.length === 1) return fail('invalid', 'This is the only chapter or deck the item is in. Add it to another first.')
          await tx.delete(t.collectionNotes).where(and(eq(t.collectionNotes.collectionId, collectionId), eq(t.collectionNotes.noteId, noteId)))
        }
        return null
      }),
    )
    return refused ?? viewOf(db.orm, noteId)
  })
}

// ---- confusion sets ----

async function setViews(conn: repo.Conn): Promise<ConfusionSetView[]> {
  const members = await conn.all<{ setId: string; id: string; title: string }>(sql`
    SELECT m.set_id AS setId, coalesce(col.id, n.id) AS id, coalesce(col.title, n.lemma) AS title
    FROM confusion_members m LEFT JOIN collections col ON col.id = m.collection_id LEFT JOIN notes n ON n.id = m.note_id
    ORDER BY col.position, m.rowid
  `)
  return (await repo.confusionSets(conn)).map((set) => ({
    id: set.id,
    title: set.title,
    origin: set.contentKey === null ? ('user' as const) : ('supplied' as const),
    members: members.filter((m) => m.setId === set.id).map(({ id, title }) => ({ id, title })),
  }))
}

export function listConfusionSets(db: Db, _input: unknown, _now: number): Promise<Result<ConfusionSetView[]>> {
  return guard(async () => ok(await setViews(db.orm)))
}

/** Makes or changes a set of the user's own. Its members are chapters and decks. */
export function saveConfusionSet(db: Db, input: z.input<typeof SaveSetInput>, now: number): Promise<Result<ConfusionSetView[]>> {
  return guard(async () => {
    const parsed = SaveSetInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, title } = parsed.data
    const members = [...new Set(parsed.data.members)]
    if (members.length < 2) return fail('invalid', 'A set needs at least two different chapters or decks.')
    const refused = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        for (const member of members) {
          const found = await tx.select({ id: t.collections.id }).from(t.collections).where(eq(t.collections.id, member)).get()
          if (!found) return noCollection()
        }
        const setId = id ?? uuidv7()
        if (id === null) await tx.insert(t.confusionSets).values({ id: setId, title })
        else {
          const set = await tx.select().from(t.confusionSets).where(eq(t.confusionSets.id, id)).get()
          if (!set) return fail('not_found', 'That set does not exist.')
          if (set.contentKey !== null) return fail('invalid', 'Supplied sets cannot be changed.')
          await tx.update(t.confusionSets).set({ title }).where(eq(t.confusionSets.id, id))
          await tx.delete(t.confusionMembers).where(eq(t.confusionMembers.setId, id))
        }
        for (const collectionId of members) await tx.insert(t.confusionMembers).values({ setId, collectionId })
        return null
      }),
    )
    return refused ?? ok(await setViews(db.orm))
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
  seenAt: number | null
  doubtNote: string | null
  authorDoubt: string | null
}

/** `from` is everything from FROM on, with `notes` as `n`. */
const hits = (conn: repo.Conn, from: SQL): Promise<HitRow[]> =>
  conn.all<HitRow>(sql`
    SELECT n.id, n.track, n.kind, n.lemma, json_extract(n.data, '$.gloss') AS gloss, n.cefr,
           n.review_status AS reviewStatus, n.doubt_note IS NOT NULL AS doubtful,
           (SELECT max(c.last_review_at) FROM cards c WHERE c.note_id = n.id AND c.deleted_at IS NULL) AS seenAt, n.doubt_note AS doubtNote,
           CASE WHEN n.origin = 'supplied' THEN n.author_doubt END AS authorDoubt
    ${from}
  `)

const toHit = ({ doubtNote: _doubtNote, authorDoubt, doubtful, ...rest }: HitRow): NoteHit => ({ ...rest, doubtful: doubtful === 1, unsure: authorDoubt !== null })

/** The notes of `ids` that are there, in the order of `ids`. */
export const noteHits = async (conn: repo.Conn, ids: readonly string[]): Promise<NoteHit[]> => (await filtered(conn, ids, sql``)).map(toHit)

/** The notes of `ids`, in their order, that are there and pass the filters. */
function filtered(conn: repo.Conn, ids: readonly string[], only: SQL): Promise<HitRow[]> {
  return hits(
    conn,
    sql`FROM json_each(${JSON.stringify(ids)}) q CROSS JOIN notes n ON n.id = q.value
        WHERE n.deleted_at IS NULL ${only} ORDER BY q.key`,
  )
}

const matching = async (conn: repo.Conn, table: 'search_words' | 'search_parts', match: string): Promise<string[]> => {
  const index = sql.identifier(table)
  const rows = await conn.all<{ id: string }>(
    sql`SELECT note_id AS id FROM ${index} WHERE ${index} MATCH ${match} ORDER BY bm25(${index}, 0.0, 10.0, 1.0)`,
  )
  return rows.map((r) => r.id)
}

/** What the user typed, as a string that FTS5 reads as text and never as syntax. */
const quoted = (text: string): string => `"${text.replaceAll('"', '""')}"`
const fold = (text: string): string => text.toLowerCase().replaceAll('ä', 'a').replaceAll('ö', 'o')
/** What the two search indexes hold beside the lemma. The same as in migration 0006, for the search without an index. */
const SEARCHED = ['text', 'gloss', 'detail.nuance', 'detail.neutralEquivalent', 'detail.region', 'detail.rudeness', 'detail.currency']
  .map((field) => `coalesce(nullif(json_extract(n.data, '$.${field}'), 'none'), '')`)
  .join(` || ' ' || `)
/** SQLite's lower() knows ASCII only, so Ä and Ö are replaced by name. */
const folded = sql.raw(
  `replace(replace(replace(replace(lower(n.lemma || ' ' || ${SEARCHED}), 'Ä', 'a'), 'Ö', 'o'), 'ä', 'a'), 'ö', 'o')`,
)

/**
 * Words with prefixes, then parts of words; if neither finds anything, again with ä as a and ö as o
 * (architecture.md section 7).
 */
async function search(
  conn: repo.Conn,
  query: string,
  only: SQL,
): Promise<{ rows: HitRow[]; folded: boolean }> {
  const text = query.normalize('NFC').replaceAll('\0', ' ')
  const tokens = text.split(/\s+/u).filter((token) => /[\p{L}\p{N}]/u.test(token))
  if (tokens.length === 0) return { rows: [], folded: false }

  const ids = new Set(await matching(conn, 'search_words', tokens.map((t) => `${quoted(t)}*`).join(' ')))
  // The trigram index cannot look for fewer than three characters.
  if (tokens.every((token) => [...token].length >= 3))
    for (const id of await matching(conn, 'search_parts', tokens.map(quoted).join(' '))) ids.add(id)

  const exact = await filtered(conn, [...ids], only)
  if (exact.length > 0) {
    const wanted = text.trim().toLowerCase()
    // The word itself, then what means it, then what only mentions it.
    const near = (row: HitRow) => (row.lemma.toLowerCase() === wanted ? 2 : Number(`${row.lemma} ${row.gloss ?? ''}`.toLowerCase().includes(wanted)))
    return { rows: exact.sort((a, b) => near(b) - near(a)), folded: false }
  }

  const conditions = tokens.map((token) => {
    const bare = fold(token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    return sql`${folded} LIKE ${`%${bare.replace(/[\\%_]/g, '\\$&')}%`} ESCAPE '\\'`
  })
  const loose = await conn.all<{ id: string }>(
    sql`SELECT n.id FROM notes n WHERE n.deleted_at IS NULL AND ${sql.join(conditions, sql` AND `)} ORDER BY length(n.lemma), n.lemma, n.id`,
  )
  const rows = await filtered(conn, loose.map((r) => r.id), only)
  return { rows, folded: rows.length > 0 }
}

/**
 * The ids of the notes that are in one state of progress, as SQL on `n` (REQ-027). Whether a card is
 * settled depends on S90, which SQL cannot work out, so the seen cards are read. Suspended cards count
 * as seen, but not towards settled.
 */
async function ofProgress(conn: repo.Conn, progress: Filters['progress']): Promise<SQL> {
  if (progress === null) return sql``
  if (progress === 'new') return sql`AND NOT EXISTS (SELECT 1 FROM cards c WHERE c.note_id = n.id AND c.deleted_at IS NULL AND c.state <> 0)`
  const cards = await repo.packed<Omit<CardStanding, 'collectionId'> & { noteId: string; counts: number }>(
    conn,
    sql`SELECT json_group_array(json_array(c.note_id, c.state, c.stability, c.stability_fast, c.difficulty, c.success_days, c.first_rating, c.suspended_at IS NULL AND ${repo.studied})) AS rows
        FROM cards c
        WHERE c.deleted_at IS NULL AND c.note_id IN (SELECT note_id FROM cards WHERE state <> 0 AND deleted_at IS NULL)`,
    ['noteId', 'state', 'stability', 'stabilityFast', 'difficulty', 'successDays', 'firstRating', 'counts'],
  )
  const { scheduler } = await schedulerFor(conn)
  // Undefined while only cards that do not count have come by.
  const settled = new Map<string, boolean | undefined>()
  for (const card of cards) {
    const before = settled.get(card.noteId)
    settled.set(card.noteId, card.counts ? before !== false && isSettled(scheduler, { ...card, collectionId: '' }) : before)
  }
  const ids = [...settled].filter(([, all]) => (all ?? false) === (progress === 'settled')).map(([id]) => id)
  return sql`AND n.id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`
}

/**
 * Region, rudeness and tier of English items (R7.1.5), as SQL on `n`. An item the user has edited keeps its
 * old data while a supplied version waits, so what the data lacks is read from there. A supplied item without
 * a word on rudeness has none. Once the user keeps their own version, nobody has judged it, so it is not "safe".
 */
function ofEnglish({ region, rudeness, tier }: Pick<Filters, 'region' | 'rudeness' | 'tier'>): SQL {
  const field = (name: string) => sql`coalesce(json_extract(n.data, ${`$.detail.${name}`}), json_extract(n.pending_update, ${`$.detail.${name}`}))`
  const parts: SQL[] = []
  if (region !== null) parts.push(sql`AND ${field('region')} = ${region}`)
  if (tier !== null) parts.push(sql`AND ${field('tier')} = ${tier}`)
  if (rudeness === 'safe') parts.push(sql`AND coalesce(${field('rudeness')}, CASE WHEN n.origin = 'supplied' AND (n.edited_at IS NULL OR n.pending_update IS NOT NULL) THEN 'none' END) = 'none'`)
  if (rudeness === 'mild') parts.push(sql`AND ${field('rudeness')} = 'mild'`)
  if (rudeness === 'rude') parts.push(sql`AND ${field('rudeness')} IN ('rude', 'offensive')`)
  return sql.join(parts, sql` `)
}

export function listNotes(db: Db, input: z.input<typeof ListNotesInput>, _now: number): Promise<Result<NoteList>> {
  return guard(async () => {
    const parsed = ListNotesInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { track, collectionId, query, offset, level, progress, order, reading, region, rudeness, tier } = parsed.data
    const inTrack = track === null ? sql`` : sql`AND n.track = ${track}`
    const only = sql`${inTrack} ${level === null ? sql`` : sql`AND n.cefr LIKE ${`${level}%`}`} ${await ofProgress(db.orm, progress)} ${reading === null ? sql`` : sql`AND ${reading === 'unread' ? unread : inDoubt}`} ${ofEnglish({ region, rudeness, tier })}`
    const page = (rows: HitRow[]) => rows.slice(offset, offset + PAGE_SIZE).map(toHit)

    if (query !== '') {
      const inCollection =
        collectionId === null ? sql`` : sql`AND EXISTS (SELECT 1 FROM collection_notes cn WHERE cn.note_id = n.id AND cn.collection_id = ${collectionId})`
      const found = await search(db.orm, query, sql`${only} ${inCollection}`)
      // The sort keeps the best matches first among those seen at the same time or never.
      if (order === 'seen') found.rows.sort((a, b) => (b.seenAt ?? 0) - (a.seenAt ?? 0))
      return ok({ hits: page(found.rows), total: found.rows.length, folded: found.folded })
    }
    const from =
      collectionId === null
        ? sql`FROM notes n WHERE n.deleted_at IS NULL ${only}`
        : sql`FROM collection_notes cn JOIN notes n ON n.id = cn.note_id WHERE cn.collection_id = ${collectionId} AND n.deleted_at IS NULL ${only}`
    const usual = collectionId === null ? sql`n.lemma COLLATE NOCASE, n.id` : sql`cn.position, n.id`
    const total = (await db.orm.get<{ n: number }>(sql`SELECT count(*) AS n ${from}`))?.n ?? 0
    const rows = await hits(db.orm, sql`${from} ORDER BY ${order === 'seen' ? sql`seenAt DESC NULLS LAST, ` : sql``}${usual} LIMIT ${PAGE_SIZE} OFFSET ${offset}`)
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
  const { scheduler } = await schedulerFor(conn)
  return {
    id: note.id,
    track: note.track,
    kind: note.kind,
    lemma: note.lemma,
    gloss: data.gloss,
    cefr: note.cefr as Cefr | null,
    reviewStatus: note.reviewStatus,
    doubtful: note.doubtNote !== null,
    unsure: note.origin === 'supplied' && note.authorDoubt !== null,
    seenAt: cards.reduce<number | null>((last, c) => (c.lastReviewAt !== null && c.lastReviewAt > (last ?? 0) ? c.lastReviewAt : last), null),
    pos: note.pos,
    origin: note.origin,
    detail: data.detail,
    cards: cards.map((c) => ({
      id: c.id,
      version: c.version,
      suspended: c.suspendedAt !== null,
      withdrawn: c.withdrawnAt !== null,
      state: c.state,
      s90Days: c.state === 0 ? 0 : scheduler.s90(repo.toCard(c)),
      dueAt: c.dueAt,
      buriedUntilDay: c.buriedUntilDay,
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
    const rows = await hits(db.orm, sql`FROM notes n WHERE ${inDoubt} AND n.deleted_at IS NULL ORDER BY n.lemma COLLATE NOCASE, n.id`)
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

// ---- B3 & B4: inline note edit, add card, soft delete & undo (REQ-6107) ----

/** Its cards change with it, also deleted ones, which can come back. Schedules stay. See `followEdit`. */
export function editNote(db: Db, input: z.input<typeof EditNoteInput>, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = EditNoteInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, lemma, pos, cefr, gloss, nuance, spoken, pronunciation, examples } = parsed.data
    const edit = async (tx: repo.Conn) => {
      const existing = await tx
        .select()
        .from(t.notes)
        .where(and(eq(t.notes.id, id), isNull(t.notes.deletedAt)))
        .get()
      if (!existing) return false
      const prev = readJson(NoteData, existing.data)
      const lemmaChanged = lemma.trim().toLowerCase() !== existing.lemma.trim().toLowerCase()
      const detail: NoteDetail = {
        ...prev.detail,
        ...(lemmaChanged ? { forms: [] } : {}),
        nuance: nuance || null,
        spoken: spoken || null,
        examples,
      }
      // It showed the old word (REQ-029).
      if (lemmaChanged) delete detail.picture
      if (pronunciation !== undefined) {
        if (pronunciation === null) delete detail.pronunciation
        else detail.pronunciation = pronunciation
      }
      // Whoever read it read the other words.
      delete detail.readBy
      const nextData = noteData(gloss || null, detail)
      const before = { track: existing.track, lemma: existing.lemma, gloss: prev.gloss, ...prev.detail }
      const after = { track: existing.track, lemma, gloss: nextData.gloss, ...detail }
      for (const card of await tx.select().from(t.cards).where(eq(t.cards.noteId, id))) {
        const next = followEdit({ prompt: readJson(CardPrompt, card.prompt), answer: readJson(CardAnswer, card.answer) }, before, after)
        if (next)
          await tx
            .update(t.cards)
            .set({ prompt: writeJson(CardPrompt, next.prompt), answer: writeJson(CardAnswer, next.answer), version: card.version + 1 })
            .where(eq(t.cards.id, card.id))
      }
      await tx
        .update(t.notes)
        .set({
          lemma,
          pos: pos || null,
          cefr,
          data: writeJson(NoteData, nextData),
          editedAt: now,
        })
        .where(and(eq(t.notes.id, id), isNull(t.notes.deletedAt)))
      return true
    }
    const updated = await db.write(now, () => db.orm.transaction(edit))
    return updated ? viewOf(db.orm, id) : noNote()
  })
}

export function addCard(db: Db, input: z.input<typeof AddCardInput>, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = AddCardInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { noteId, mode, prompt, answer } = parsed.data
    const { scheduler } = await schedulerFor(db.orm)
    const state = scheduler.newState(now)
    const added = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const note = await tx
          .select({ id: t.notes.id })
          .from(t.notes)
          .where(and(eq(t.notes.id, noteId), isNull(t.notes.deletedAt)))
          .get()
        if (!note) return false
        const last = await tx.get<{ n: number }>(sql`SELECT coalesce(max(place), -1) AS n FROM cards WHERE note_id = ${noteId}`)
        await tx.insert(t.cards).values({
          ...state,
          id: uuidv7(),
          noteId,
          mode,
          prompt: writeJson(CardPrompt, prompt),
          answer: writeJson(CardAnswer, answer),
          place: (last?.n ?? -1) + 1,
        })
        await tx.update(t.notes).set({ editedAt: now }).where(eq(t.notes.id, noteId))
        return true
      }),
    )
    return added ? viewOf(db.orm, noteId) : noNote()
  })
}

export function deleteNote(db: Db, input: { id: string }, now: number): Promise<Result<DeleteNoteResult>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id } = parsed.data
    const res = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const note = await tx
          .select({ id: t.notes.id })
          .from(t.notes)
          .where(and(eq(t.notes.id, id), isNull(t.notes.deletedAt)))
          .get()
        if (!note) return null
        await tx.update(t.notes).set({ deletedAt: now }).where(eq(t.notes.id, id))
        const cards = await tx.update(t.cards).set({ deletedAt: now }).where(and(eq(t.cards.noteId, id), isNull(t.cards.deletedAt)))
        return { id, cardsDeleted: cards.rowsAffected }
      }),
    )
    return res ? ok(res) : noNote()
  })
}

export function restoreNote(db: Db, input: { id: string }, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id } = parsed.data
    const restored = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const note = await tx.select({ id: t.notes.id, deletedAt: t.notes.deletedAt }).from(t.notes).where(eq(t.notes.id, id)).get()
        if (!note) return false
        if (note.deletedAt === null) return true
        await tx.update(t.notes).set({ deletedAt: null }).where(eq(t.notes.id, id))
        await tx
          .update(t.cards)
          .set({ deletedAt: null })
          .where(and(eq(t.cards.noteId, id), sql`${t.cards.deletedAt} >= ${note.deletedAt}`))
        return true
      }),
    )
    return restored ? viewOf(db.orm, id) : noNote()
  })
}

export function deleteCard(db: Db, input: { id: string }, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id } = parsed.data
    const noteId = await db.write(now, async () => {
      const card = await db.orm
        .select({ id: t.cards.id, noteId: t.cards.noteId })
        .from(t.cards)
        .where(and(eq(t.cards.id, id), isNull(t.cards.deletedAt)))
        .get()
      if (!card) return null
      await db.orm.update(t.cards).set({ deletedAt: now }).where(eq(t.cards.id, id))
      return card.noteId
    })
    return noteId ? viewOf(db.orm, noteId) : fail('not_found', 'That card is no longer there.')
  })
}

export function restoreCard(db: Db, input: { id: string }, now: number): Promise<Result<NoteView>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id } = parsed.data
    const noteId = await db.write(now, async () => {
      const card = await db.orm.select({ id: t.cards.id, noteId: t.cards.noteId }).from(t.cards).where(eq(t.cards.id, id)).get()
      if (!card) return null
      await db.orm.update(t.cards).set({ deletedAt: null }).where(eq(t.cards.id, id))
      return card.noteId
    })
    return noteId ? viewOf(db.orm, noteId) : fail('not_found', 'That card is no longer there.')
  })
}

export function deleteCollection(db: Db, input: { id: string }, now: number): Promise<Result<DeleteCollectionResult>> {
  return guard(async () => {
    const parsed = IdInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id } = parsed.data
    return db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const col = await tx.select().from(t.collections).where(eq(t.collections.id, id)).get()
        if (!col) return noCollection()
        if (col.origin !== 'user') return fail('invalid', 'Supplied chapters and decks cannot be deleted.')
        const members = await tx.select({ noteId: t.collectionNotes.noteId }).from(t.collectionNotes).where(eq(t.collectionNotes.collectionId, id))
        await tx.delete(t.confusionMembers).where(eq(t.confusionMembers.collectionId, id))
        await tx.delete(t.collectionNotes).where(eq(t.collectionNotes.collectionId, id))
        let orphanedNotesDeleted = 0
        for (const { noteId } of members) {
          const other = await tx
            .select({ collectionId: t.collectionNotes.collectionId })
            .from(t.collectionNotes)
            .where(eq(t.collectionNotes.noteId, noteId))
            .limit(1)
            .get()
          if (!other) {
            const removed = await tx.update(t.notes).set({ deletedAt: now }).where(and(eq(t.notes.id, noteId), isNull(t.notes.deletedAt)))
            if (removed.rowsAffected > 0) orphanedNotesDeleted++
            await tx.update(t.cards).set({ deletedAt: now }).where(and(eq(t.cards.noteId, noteId), isNull(t.cards.deletedAt)))
          }
        }
        await tx.delete(t.collections).where(eq(t.collections.id, id))
        return ok({ id, orphanedNotesDeleted })
      }),
    )
  })
}
