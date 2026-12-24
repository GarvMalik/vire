/**
 * Import (REQ-014). The file is hostile: its size, depth and number of rows are limited, and every row
 * is checked before anything is written. An import only adds.
 *
 * Into a database that already holds the user's own work, a row whose id or content key exists is
 * skipped, and no text is changed. History goes to a card as a whole or not at all: if a note is here
 * already, its cards are matched by id, or by mode and place, and a stored card that has never been
 * reviewed takes the file's reviews and schedule. A card with any log of its own stays as it is, and
 * the file's reviews of it are skipped and counted. A database that holds nothing the user made or
 * did is different: its freshly loaded supplied content is replaced by the file's, so that a new
 * installation gets back the same rows, history included.
 *
 * Study epochs stay apart (REQ-6304). Into a database in use, the reviews of the file's current epoch
 * join the current one here, and those of its past epochs go to past epochs, so a memory reset on
 * either side still holds. Exactly one epoch is open afterwards.
 */
import { createHash } from 'node:crypto'
import { sql, type SQL } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { z } from 'zod'
import { createScheduler, WEIGHT_COUNT } from '../lib/srs/scheduler'
import { CAPTURE_LIMIT, CaptureKind } from '../lib/shared/capture'
import { CardAnswer, CardPrompt, Cefr, type Track } from '../lib/shared/card'
import { DEFAULT_SETTINGS, Settings } from '../lib/shared/scheduling'
import type { Columns, ImportPreview } from '../lib/shared/transfer'
import { Draft } from './capture-service.server'
import { columnNames, EXPORTED_TABLES, JSON_FORMAT, JSON_VERSION, tableName, unescapeFormula } from './export.server'
import { LogSettings, NO_DETAIL, NoteData, noteData, PackBody, PendingUpdate, readJson, SessionQueue, writeJson } from './json.server'
import { OwnChapterBody } from './library-service.server'
import { Metrics, replayCards } from './memory-service.server'
import { activeEpochId, type Conn } from './repo.server'
import * as t from './schema'

/** A file that is refused as a whole. The message is for the user. */
export class Refused extends Error {}

/** A supplied chapter goes to 10: body, section, exercise, answer, example. */
const MAX_DEPTH = 12
const MAX_OBJECTS = 2_000_000
const MAX_VALUES = 20_000_000
const MAX_TEXT_ROWS = 100_000
const MAX_CELLS = 2_000_000
const MAX_PROBLEMS = 50
const INSERT_ROWS = 100

// ---- what a row may hold ----

const id = z.uuid()
const ms = z.number().int().min(0).max(4e12)
const count = z.number().int().min(0).max(1e9)
const whole = z.number().int().min(-1e9).max(1e9)
/** No NUL, which the database would cut the text at, and no half of a surrogate pair. */
const text = (max: number) => z.string().max(max).refine((s) => !s.includes('\0') && s.isWellFormed(), 'holds characters that cannot be saved')
const short = text(2000)
const key = text(200).nullable()
const flag = z.union([z.literal(0), z.literal(1)])
const day = z.string().regex(/^\d{4}-\d\d-\d\d$/)
const epochId = z.number().int().min(1).max(1e9)

function hasProto(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  return Object.entries(value).some(([k, v]) => k === '__proto__' || hasProto(v))
}

/** A JSON column: kept as the text it is, once that text has been checked. */
const jsonText = (schema: z.ZodType) =>
  text(2_000_000).refine((s) => {
    try {
      scan(s)
      const value: unknown = JSON.parse(s)
      return !hasProto(value) && schema.safeParse(value).success
    } catch {
      return false
    }
  }, 'is not in the expected form')

const SyncState = z.object({ hash: z.string().max(100), broken: z.array(z.string().max(5000)).max(1000) })

const scheduleState = {
  state: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  schedule_status: z.enum(['new', 'learning', 'review', 'suspended']),
  stability: z.number().min(0).max(1e6),
  stability_fast: z.number().min(0).max(1e6),
  difficulty: z.number().min(0).max(10),
  due_at: ms,
  last_review_at: ms.nullable(),
  reps: count,
  lapses: count,
  scheduled_days: z.number().min(0).max(1e6),
  learning_step: count,
}
type State = { state: number; stability: number; stability_fast: number; difficulty: number; last_review_at: number | null }
/** ts-fsrs refuses a reviewed card without a memory, so such a row could never be studied. */
const reviewedHasMemory = (s: State) =>
  s.state === 0 || (s.stability > 0 && s.stability_fast > 0 && s.difficulty >= 1 && s.last_review_at !== null)
const NO_MEMORY = 'is a reviewed card without a memory state'

export const ROW_SCHEMAS = {
  collections: z.strictObject({
    id,
    kind: z.enum(t.COLLECTION_KINDS),
    track: z.enum(t.TRACKS),
    domain: short.nullable(),
    title: short,
    cefr: short.nullable(),
    position: whole,
    // A chapter of the user's own has no sections; `OwnChapterBody` covers the supplied ones too.
    body: jsonText(z.union([OwnChapterBody, PackBody])).nullable(),
    origin: z.enum(t.ORIGINS),
    content_key: key,
    edited_at: ms.nullable(),
    content_hash: key,
    started_at: ms.nullable(),
  }),
  notes: z.strictObject({
    id,
    track: z.enum(t.TRACKS),
    kind: z.enum(t.NOTE_KINDS),
    lemma: short,
    pos: short.nullable(),
    cefr: short.nullable(),
    data: jsonText(NoteData),
    origin: z.enum(t.ORIGINS),
    source: short,
    licence: short,
    review_status: z.enum(t.REVIEW_STATUSES),
    doubt_note: short.nullable(),
    content_key: key,
    content_hash: key,
    edited_at: ms.nullable(),
    deleted_at: ms.nullable(),
    author_doubt: short.nullable(),
    pending_update: jsonText(PendingUpdate).nullable(),
    introduced_at: ms.nullable().default(null),
  }),
  collection_notes: z.strictObject({ collection_id: id, note_id: id, position: whole }),
  cards: z
    .strictObject({
      id,
      note_id: id,
      mode: z.enum(t.MODES),
      prompt: jsonText(CardPrompt),
      answer: jsonText(CardAnswer),
      suspended_at: ms.nullable(),
      leech_at: ms.nullable(),
      misses: count,
      reformulated_at: ms.nullable(),
      version: count,
      deleted_at: ms.nullable(),
      ...scheduleState,
      success_days: count,
      first_rating: z.number().int().min(1).max(4).nullable(),
      place: whole,
      withdrawn_at: ms.nullable(),
      buried_until_day: day.nullable().default(null),
    })
    .refine(reviewedHasMemory, NO_MEMORY),
  confusion_sets: z.strictObject({ id, title: short, content_key: key }),
  confusion_members: z
    .strictObject({ set_id: id, collection_id: id.nullable(), note_id: id.nullable() })
    .refine((m) => (m.collection_id === null) !== (m.note_id === null), 'must name a chapter or a note'),
  sessions: z.strictObject({
    id,
    kind: z.literal('study'),
    study_day: day,
    queue: jsonText(SessionQueue),
    position: whole,
    started_at: ms,
    last_active_at: ms,
    ended_at: ms.nullable(),
    pinned_card_id: id.nullable(),
    confusion_set_id: id.nullable(),
    collection_id: id.nullable().default(null),
    practice_mode: z.enum(t.PRACTICE_MODES).default('scheduled'),
    section_index: whole.nullable().default(null),
    max_new: whole.nullable().default(null),
  }),
  weight_sets: z.strictObject({
    id,
    model: short,
    weights: jsonText(z.array(z.number().min(-1000).max(1000)).length(WEIGHT_COUNT)),
    metrics_before: jsonText(Metrics).nullable(),
    metrics_after: jsonText(Metrics).nullable(),
    active: flag,
    created_at: ms,
  }),
  study_epochs: z.strictObject({
    id: epochId,
    started_at: ms,
    ended_at: ms.nullable(),
    reason: short,
    pre_reset_snapshot_id: short.nullable(),
    fsrs_version: short,
    fsrs_weights_json: jsonText(z.array(z.number().min(-1000).max(1000)).length(WEIGHT_COUNT)).nullable(),
    desired_retention: z.number().min(0).max(1),
  }),
  review_logs: z
    .strictObject({
      id,
      card_id: id,
      session_id: id.nullable(),
      attempt_id: id,
      rating: z.number().int().min(1).max(4),
      slip: flag,
      ...scheduleState,
      misses: count,
      leech_at: ms.nullable(),
      reviewed_at: ms,
      study_day: day,
      duration_ms: z.number().int().min(0).max(3_600_000),
      answer_text: text(5000).nullable(),
      weights_id: id.nullable(),
      settings: jsonText(LogSettings),
      rolled_back_at: ms.nullable(),
      epoch_id: epochId.default(1),
    })
    .refine(reviewedHasMemory, NO_MEMORY)
    .refine((l) => l.slip === 0 || l.rating === 2, 'is a slip that is not Hard'),
  practice_logs: z.strictObject({
    id,
    card_id: id,
    session_id: id.nullable(),
    attempt_id: id,
    collection_id: id.nullable(),
    reason: short,
    rating: z.number().int().min(1).max(4),
    reviewed_at: ms,
    study_day: day,
    duration_ms: z.number().int().min(0).max(3_600_000),
    answer_text: text(5000).nullable(),
    epoch_id: epochId.default(1),
    rolled_back_at: ms.nullable(),
  }),
  remediations: z.strictObject({
    id,
    review_log_id: id,
    cause: z.enum(['slip', 'gap']).nullable(),
    error_kind: short.nullable(),
    retry_text: text(5000).nullable(),
    retry_ok: flag.nullable(),
    skipped: flag,
  }),
  captures: z
    .strictObject({
      id,
      raw: text(CAPTURE_LIMIT),
      link: text(5000).nullable(),
      kind: CaptureKind.nullable(),
      status: z.enum(['pending', 'ready', 'failed', 'accepted', 'discarded']),
      draft: jsonText(Draft).nullable(),
      created_at: ms,
    })
    .refine((c) => c.status === 'accepted' || c.status === 'discarded' || (c.kind !== null && c.draft !== null), 'is an open capture without its draft'),
  settings: z
    .strictObject({ key: text(100), value: text(2_000_000) })
    .refine(
      (s) => jsonText(s.key === 'app' ? Settings : s.key === 'content' ? SyncState : z.unknown()).safeParse(s.value).success,
      'is not in the expected form',
    ),
}

type TableName = keyof typeof ROW_SCHEMAS
export type Row = Record<string, string | number | null>
type Tables = Record<TableName, Row[]>

// ---- reading the file ----

/** Refuses a JSON text that is too deep or has too many parts, before it is turned into objects. */
function scan(source: string): void {
  let depth = 0
  let objects = 0
  let values = 0
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i)
    if (quoted) {
      if (c === 92) i++
      else if (c === 34) quoted = false
    } else if (c === 34) quoted = true
    else if (c === 123 || c === 91) {
      if (++depth > MAX_DEPTH) throw new Refused('The file is nested too deeply to be a Vire export.')
      if (++objects > MAX_OBJECTS) throw new Refused('The file has too many parts.')
    } else if (c === 125 || c === 93) depth--
    else if (c === 44 && ++values > MAX_VALUES) throw new Refused('The file has too many parts.')
  }
}

type Problem = ImportPreview['problems'][number]
const note = (problems: Problem[], line: number, message: string) => {
  if (problems.length < MAX_PROBLEMS) problems.push({ line, message })
}

const Envelope = z.strictObject({
  format: z.literal(JSON_FORMAT),
  version: z.literal(JSON_VERSION),
  tables: z.record(z.string(), z.array(z.unknown())),
})

const pair = (a: unknown, b: unknown) => `${String(a)} ${String(b)}`
/** What must not be twice in a table. */
const UNIQUE: Record<TableName, ((r: Row) => string | null)[]> = {
  collections: [(r) => r.id as string, (r) => r.content_key as string | null],
  notes: [(r) => r.id as string, (r) => r.content_key as string | null],
  collection_notes: [(r) => pair(r.collection_id, r.note_id)],
  cards: [(r) => r.id as string],
  confusion_sets: [(r) => r.id as string, (r) => r.content_key as string | null],
  confusion_members: [(r) => pair(r.set_id, r.collection_id ?? r.note_id)],
  sessions: [(r) => r.id as string],
  weight_sets: [(r) => r.id as string, (r) => (r.active === 1 ? `active ${String(r.model)}` : null)],
  study_epochs: [(r) => String(r.id)],
  review_logs: [(r) => r.id as string, (r) => r.attempt_id as string],
  practice_logs: [(r) => r.id as string, (r) => r.attempt_id as string],
  remediations: [(r) => r.id as string],
  captures: [(r) => r.id as string],
  settings: [(r) => r.key as string],
}
/** Column, and the table whose `id` it names. Each table is read after the ones it refers to. */
const REFERENCES: Partial<Record<TableName, [string, TableName][]>> = {
  collection_notes: [['collection_id', 'collections'], ['note_id', 'notes']],
  cards: [['note_id', 'notes']],
  confusion_members: [['set_id', 'confusion_sets'], ['collection_id', 'collections'], ['note_id', 'notes']],
  sessions: [['confusion_set_id', 'confusion_sets'], ['collection_id', 'collections']],
  review_logs: [['card_id', 'cards'], ['session_id', 'sessions'], ['weights_id', 'weight_sets'], ['epoch_id', 'study_epochs']],
  practice_logs: [['card_id', 'cards'], ['session_id', 'sessions'], ['collection_id', 'collections'], ['epoch_id', 'study_epochs']],
  remediations: [['review_log_id', 'review_logs']],
}

const madeEpoch = (id: number, from: number, to: number | null): Row => ({
  id,
  started_at: from,
  ended_at: to,
  reason: id === 1 ? 'initial' : 'imported',
  pre_reset_snapshot_id: null,
  fsrs_version: 'FSRS-7',
  fsrs_weights_json: null,
  desired_retention: DEFAULT_SETTINGS.desiredRetention,
})

/** The epochs of a file made before they were exported, as far as its reviews and cards show them. */
function epochsFromLogs(tables: Tables): Row[] {
  const spans = new Map<number, { from: number; to: number }>()
  for (const log of tables.review_logs) {
    const [epoch, time] = [Number(log.epoch_id), Number(log.reviewed_at)]
    const span = spans.get(epoch)
    spans.set(epoch, { from: Math.min(span?.from ?? time, time), to: Math.max(span?.to ?? time, time) })
  }
  const out = [...spans].sort(([a], [b]) => a - b).map(([epoch, { from, to }]) => madeEpoch(epoch, epoch === 1 ? 0 : from, to))
  const last = out.at(-1)
  if (!last) return [madeEpoch(1, 0, null)]
  // Cards that were reviewed in the last epoch and yet have no last review were reset after it.
  const live = new Set(tables.review_logs.filter((l) => l.epoch_id === last.id && l.rolled_back_at === null).map((l) => l.card_id))
  const reset = live.size > 0 && !tables.cards.some((c) => live.has(c.id) && c.last_review_at !== null)
  if (reset) out.push(madeEpoch(Number(last.id) + 1, Number(last.ended_at), null))
  else last.ended_at = null
  return out
}

/** With exactly one epoch open: the newest open one, or else the newest. */
function oneOpen(epochs: Row[]): Row[] {
  if (epochs.length === 0) return [madeEpoch(1, 0, null)]
  const newest = (list: Row[]) => list.reduce((max, e) => Math.max(max, Number(e.id)), 0)
  const open = epochs.filter((e) => e.ended_at === null)
  const current = newest(open.length > 0 ? open : epochs)
  return epochs.map((e) => ({ ...e, ended_at: e.id === current ? null : (e.ended_at ?? e.started_at ?? 0) }))
}

function readVire(source: string, problems: Problem[]): Tables {
  scan(source)
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    throw new Refused('The file is not readable JSON. It may be cut off.')
  }
  const envelope = Envelope.safeParse(value)
  if (!envelope.success) throw new Refused('This is not a Vire export, or it was made by a newer version of Vire.')
  const names = EXPORTED_TABLES.map(tableName) as TableName[]
  for (const name of Object.keys(envelope.data.tables))
    if (!(names as string[]).includes(name)) note(problems, 0, `The table ${name.slice(0, 40)} is not known and is left out.`)

  // Files made before epochs were exported have their numbers on the reviews only.
  const withEpochs = envelope.data.tables.study_epochs !== undefined
  const out = {} as Tables
  const ids = new Map<TableName, Set<string>>()
  for (const name of names) {
    const rows: Row[] = []
    const seen = UNIQUE[name].map(() => new Set<string>())
    const known = new Set<string>()
    for (const [i, raw] of (envelope.data.tables[name] ?? []).entries()) {
      const parsed = ROW_SCHEMAS[name].safeParse(raw)
      if (!parsed.success) {
        const issue = parsed.error.issues[0]
        note(problems, i + 1, `${name}, row ${i + 1}: ${issue?.path.join('.') ?? ''} ${issue?.message ?? 'cannot be read'}`)
        continue
      }
      // The checks add defaults inside JSON texts only, so the row is as it was in the file.
      const row = parsed.data as Row
      const missing = REFERENCES[name]?.find(
        ([column, table]) => row[column] !== null && (withEpochs || table !== 'study_epochs') && !ids.get(table)?.has(String(row[column])),
      )
      if (missing) {
        note(problems, i + 1, `${name}, row ${i + 1}: ${missing[0]} names a row that is not in the file.`)
        continue
      }
      const keys = UNIQUE[name].map((of) => of(row))
      if (keys.some((k, j) => k !== null && seen[j]?.has(k))) {
        note(problems, i + 1, `${name}, row ${i + 1}: is in the file twice.`)
        continue
      }
      keys.forEach((k, j) => k !== null && seen[j]?.add(k))
      if (row.id !== undefined) known.add(String(row.id))
      rows.push(row)
    }
    out[name] = rows
    ids.set(name, known)
  }
  out.study_epochs = withEpochs ? oneOpen(out.study_epochs) : epochsFromLogs(out)
  return out
}

// ---- what an import would do ----

/** What an import added, which is what undoing it takes away. */
export type ImportedIds = { noteIds: string[]; cardIds: string[]; collectionIds: string[] }

export type Plan = {
  preview: Omit<ImportPreview, 'token'>
  /** Changes if the file or the database would now give another result. */
  token: string
  /** Deletes what a pristine database loaded by itself, then adds the rows. Call inside one transaction. */
  apply(conn: Conn): Promise<ImportedIds>
}

const sha = (value: string) => createHash('sha256').update(value).digest('hex')

/** True if nothing in the database was made or done by the user. */
async function isPristine(conn: Conn): Promise<boolean> {
  const row = await conn.get<{ used: number }>(sql`
    SELECT EXISTS (SELECT 1 FROM review_logs) OR EXISTS (SELECT 1 FROM practice_logs) OR EXISTS (SELECT 1 FROM remediations) OR EXISTS (SELECT 1 FROM weight_sets)
        OR EXISTS (SELECT 1 FROM captures)
        OR EXISTS (SELECT 1 FROM notes WHERE origin = 'user' OR edited_at IS NOT NULL OR doubt_note IS NOT NULL OR deleted_at IS NOT NULL)
        OR EXISTS (SELECT 1 FROM cards WHERE reformulated_at IS NOT NULL OR buried_until_day IS NOT NULL OR (suspended_at IS NOT NULL AND withdrawn_at IS NULL))
        OR EXISTS (SELECT 1 FROM collections WHERE origin = 'user' OR edited_at IS NOT NULL)
        OR EXISTS (SELECT 1 FROM confusion_sets WHERE content_key IS NULL) AS used
  `)
  return row?.used === 0
}

async function insert(conn: Conn, name: string, columns: readonly string[], rows: readonly Row[]): Promise<void> {
  const names = sql.join(columns.map((c) => sql.identifier(c)), sql`, `)
  for (let i = 0; i < rows.length; i += INSERT_ROWS) {
    const values = rows.slice(i, i + INSERT_ROWS).map((row) => sql`(${sql.join(columns.map((c) => sql`${row[c] ?? null}`), sql`, `)})`)
    await conn.run(sql`INSERT INTO ${sql.identifier(name)} (${names}) VALUES ${sql.join(values, sql`, `)}`)
  }
}

async function insertAll(conn: Conn, tables: Tables): Promise<void> {
  for (const table of EXPORTED_TABLES) await insert(conn, tableName(table), columnNames(table), tables[tableName(table) as TableName])
}

const cardSpot = (noteKey: Row[string] | undefined, card: Row) => `${noteKey} ${card.mode} ${card.place}`

/** The supplied items and cards that are here, by what they are and not by id: ids differ between installations. */
async function suppliedHere(conn: Conn): Promise<{ notes: Set<Row[string] | undefined>; cards: Set<string> }> {
  const notes = await conn.all<Row>(sql`SELECT content_key FROM notes WHERE content_key IS NOT NULL`)
  const cards = await conn.all<Row>(sql`SELECT n.content_key, c.mode, c.place FROM cards c JOIN notes n ON n.id = c.note_id WHERE n.content_key IS NOT NULL`)
  return { notes: new Set(notes.map((n) => n.content_key)), cards: new Set(cards.map((c) => cardSpot(c.content_key, c))) }
}

/** What undoing an import took away. Importing it again brings it back; what the user deleted stays deleted. */
async function takenByUndo(conn: Conn): Promise<{ notes: Set<string>; cards: Set<string> }> {
  const notes = await conn.all<{ id: string }>(sql`
    SELECT n.id FROM import_batches b JOIN json_each(b.note_ids) j JOIN notes n ON n.id = j.value AND n.deleted_at = b.undone_at`)
  const cards = await conn.all<{ id: string }>(sql`
    SELECT c.id FROM import_batches b JOIN json_each(b.card_ids) j JOIN cards c ON c.id = j.value AND c.deleted_at = b.undone_at
    UNION SELECT c.id FROM import_batches b JOIN json_each(b.note_ids) j JOIN cards c ON c.note_id = j.value AND c.deleted_at = b.undone_at`)
  return { notes: new Set(notes.map((n) => n.id)), cards: new Set(cards.map((c) => c.id)) }
}

type Revived = { notes: string[]; cards: string[] }

/** The epoch here of each of the file's that `logs` name, and the past epochs that have to be added for it. */
async function epochsHere(conn: Conn, epochs: readonly Row[], logs: readonly Row[]): Promise<{ to: Map<Row[string] | undefined, number>; added: Row[] }> {
  const here = await conn.all<{ id: number; started_at: number; ended_at: number | null; reason: string }>(sql`SELECT id, started_at, ended_at, reason FROM study_epochs`)
  const current = await activeEpochId(conn)
  const used = new Set(logs.map((l) => l.epoch_id))
  const to = new Map<Row[string] | undefined, number>()
  const added: Row[] = []
  let last = here.reduce((max, e) => Math.max(max, e.id), 0)
  for (const epoch of epochs) {
    if (!used.has(epoch.id)) continue
    if (epoch.ended_at === null) {
      to.set(epoch.id, current)
      continue
    }
    // The same past epoch, from an export of this very database.
    const same = here.find((e) => e.started_at === epoch.started_at && e.ended_at === epoch.ended_at && e.reason === epoch.reason)
    if (!same) added.push({ ...epoch, id: ++last })
    to.set(epoch.id, same?.id ?? last)
  }
  return { to, added }
}

/** What of `tables` is not in the database yet, with references moved to the rows that are. */
async function onlyNew(
  conn: Conn,
  tables: Tables,
  problems: Problem[],
): Promise<{ rows: Tables; adopted: { id: string; from: Row }[]; introduced: { id: string; at: number }[]; revived: Revived }> {
  const column = async (query: SQL) => new Set((await conn.all<{ k: string | number }>(query)).map((r) => String(r.k)))
  /** Maps each id of the file to the id it has here; `added` are those that are new. */
  const match = async (name: 'collections' | 'notes' | 'confusion_sets') => {
    const rows = await conn.all<Row>(sql`SELECT id, content_key FROM ${sql.identifier(name)}`)
    const byId = new Set(rows.map((r) => String(r.id)))
    const byKey = new Map(rows.filter((r) => r.content_key !== null).map((r) => [r.content_key, String(r.id)]))
    const to = new Map<string, string>()
    const added = new Set<string>()
    for (const r of tables[name]) {
      const from = r.id as string
      const there = byId.has(from) ? from : byKey.get(r.content_key ?? null)
      if (there === undefined) added.add(from)
      to.set(from, there ?? from)
    }
    return { to, added, rows: tables[name].filter((r) => added.has(r.id as string)) }
  }
  const moved = (to: Map<string, string>, value: Row[string] | undefined) => (typeof value === 'string' ? (to.get(value) ?? value) : null)

  const collections = await match('collections')
  const notes = await match('notes')
  const sets = await match('confusion_sets')

  const memberships = await column(sql`SELECT collection_id || ' ' || note_id AS k FROM collection_notes`)
  const collectionNotes = tables.collection_notes
    .filter((r) => collections.added.has(r.collection_id as string) || notes.added.has(r.note_id as string))
    .map((r): Row => ({ ...r, collection_id: moved(collections.to, r.collection_id), note_id: moved(notes.to, r.note_id) }))
    .filter((r) => !memberships.has(pair(r.collection_id, r.note_id)))

  const { added: newCardRows, to: cardTo } = matchCards(
    await conn.all<Row>(sql`SELECT id, note_id, mode, place, deleted_at FROM cards`),
    tables.cards,
    notes,
  )
  const reviewed = await column(sql`SELECT DISTINCT card_id AS k FROM review_logs`)
  const withLogs = new Set(tables.review_logs.map((r) => r.card_id))
  /** Stored cards that have never been reviewed and get the file's history or snooze state, with the file's row. */
  const adopted = tables.cards
    .filter((r) => (withLogs.has(r.id) || r.buried_until_day !== null) && cardTo.has(r.id as string) && !reviewed.has(cardTo.get(r.id as string) as string))
    .map((r) => ({ id: cardTo.get(r.id as string) as string, from: r }))
  const takes = new Map([
    ...newCardRows.map((r) => [r.id as string, r.id as string] as const),
    ...adopted.map((a) => [a.from.id as string, a.id] as const),
  ])

  const members = tables.confusion_members
    .filter((r) => sets.added.has(r.set_id as string))
    .map((r): Row => ({
      set_id: r.set_id as string,
      collection_id: moved(collections.to, r.collection_id),
      note_id: moved(notes.to, r.note_id),
    }))

  const haveSessions = await column(sql`SELECT id AS k FROM sessions`)
  const sessions = tables.sessions
    .filter((r) => !haveSessions.has(r.id as string))
    .map((r): Row => ({ ...r, confusion_set_id: moved(sets.to, r.confusion_set_id), collection_id: moved(collections.to, r.collection_id) }))

  const haveWeights = await column(sql`SELECT id AS k FROM weight_sets`)
  // Which weights are in use is not changed by an import.
  const weightSets = tables.weight_sets.filter((r) => !haveWeights.has(r.id as string)).map((r): Row => ({ ...r, active: 0 }))

  const haveLogs = await column(sql`SELECT id AS k FROM review_logs`)
  const haveAttempts = await column(sql`SELECT attempt_id AS k FROM review_logs`)
  const newRows = tables.review_logs
    .filter((r) => takes.has(r.card_id as string) && !haveLogs.has(r.id as string) && !haveAttempts.has(r.attempt_id as string))

  const havePracticeLogs = await column(sql`SELECT id AS k FROM practice_logs`)
  const havePracticeAttempts = await column(sql`SELECT attempt_id AS k FROM practice_logs`)
  const cardDest = new Map([
    ...newCardRows.map((r) => [r.id as string, r.id as string] as const),
    ...cardTo.entries(),
  ])
  const newPracticeRows = tables.practice_logs.filter(
    (r) => cardDest.has(r.card_id as string) && !havePracticeLogs.has(r.id as string) && !havePracticeAttempts.has(r.attempt_id as string),
  )

  const epochs = await epochsHere(conn, tables.study_epochs, [...newRows, ...newPracticeRows])
  const logs = newRows.map((r): Row => ({ ...r, card_id: takes.get(r.card_id as string) as string, epoch_id: epochs.to.get(r.epoch_id) ?? null }))
  const practiceLogs = newPracticeRows.map(
    (r): Row => ({
      ...r,
      card_id: cardDest.get(r.card_id as string) as string,
      collection_id: moved(collections.to, r.collection_id),
      epoch_id: epochs.to.get(r.epoch_id) ?? null,
    }),
  )
  const left = tables.review_logs.filter((r) => !haveLogs.has(r.id as string)).length - logs.length
  if (left > 0) note(problems, 0, `${left} reviews belong to cards that are already there, and are not imported.`)

  const newLogs = new Set(logs.map((r) => r.id))
  const haveRemediations = await column(sql`SELECT id AS k FROM remediations`)
  const haveCaptures = await column(sql`SELECT id AS k FROM captures`)
  const haveSettings = await column(sql`SELECT key AS k FROM settings`)
  const rows: Tables = {
    collections: collections.rows,
    notes: notes.rows,
    collection_notes: collectionNotes,
    cards: newCardRows,
    confusion_sets: sets.rows,
    confusion_members: members,
    sessions,
    weight_sets: weightSets,
    study_epochs: epochs.added,
    review_logs: logs,
    practice_logs: practiceLogs,
    remediations: tables.remediations.filter((r) => newLogs.has(r.review_log_id) && !haveRemediations.has(r.id as string)),
    captures: tables.captures.filter((r) => !haveCaptures.has(r.id as string)),
    // How the app is set here stays as it is, also where nobody has saved a setting yet.
    settings: tables.settings.filter((r) => r.key !== 'content' && r.key !== 'app' && !haveSettings.has(r.key as string)),
  }
  const taken = await takenByUndo(conn)
  const back = (list: readonly Row[], to: ReadonlyMap<string, string>, gone: ReadonlySet<string>) =>
    list.filter((r) => r.deleted_at === null).flatMap((r) => to.get(r.id as string) ?? []).filter((id) => gone.has(id))
  const introduced = tables.notes
    .filter((r) => !notes.added.has(r.id as string) && typeof r.introduced_at === 'number')
    .map((r) => ({ id: notes.to.get(r.id as string) as string, at: r.introduced_at as number }))
  return { rows, adopted, introduced, revived: { notes: back(tables.notes, notes.to, taken.notes), cards: back(tables.cards, cardTo, taken.cards) } }
}

type NoteMatch = { to: Map<string, string>; added: Set<string> }

/**
 * Which cards of the file are new, and which stored card each of the others is: the one with its id,
 * or else the one of the same note, mode and place.
 */
function matchCards(stored: readonly Row[], file: readonly Row[], notes: NoteMatch): { added: Row[]; to: Map<string, string> } {
  const byId = new Map(stored.map((c) => [c.id as string, c]))
  // Cards that are not deleted are matched first.
  const places = new Map<string, string[]>()
  for (const c of [...stored].sort((a, b) => Number(a.deleted_at !== null) - Number(b.deleted_at !== null))) {
    const place = `${c.note_id} ${c.mode} ${c.place}`
    places.set(place, [...(places.get(place) ?? []), c.id as string])
  }
  const to = new Map<string, string>()
  const taken = new Set<string>()
  const noteOf = (card: Row) => notes.to.get(card.note_id as string) as string
  const match = (card: Row, found: string) => {
    to.set(card.id as string, found)
    taken.add(found)
  }
  for (const card of file) if (byId.get(card.id as string)?.note_id === noteOf(card)) match(card, card.id as string)
  const added: Row[] = []
  for (const card of file) {
    if (to.has(card.id as string)) continue
    const found = places.get(`${noteOf(card)} ${card.mode} ${card.place}`)?.find((id) => !taken.has(id))
    if (found !== undefined) match(card, found)
    // A note found only by its content key is another installation's: it keeps to its own cards.
    else if (!byId.has(card.id as string) && (notes.added.has(card.note_id as string) || noteOf(card) === card.note_id)) added.push(card)
  }
  return { added, to }
}

/** What goes with a card's history. Its text and its place stay as they are. */
const SCHEDULE_COLUMNS = [
  'state', 'schedule_status', 'stability', 'stability_fast', 'difficulty', 'due_at', 'last_review_at', 'reps', 'lapses',
  'scheduled_days', 'learning_step', 'misses', 'leech_at', 'reformulated_at', 'suspended_at', 'success_days', 'first_rating', 'buried_until_day',
] as const

/** What the sync loaded by itself, in an order that leaves no reference hanging. */
const SUPPLIED = ['collection_notes', 'confusion_members', 'sessions', 'cards', 'notes', 'confusion_sets', 'collections'] as const

const tally = (tables: Tables) => ({
  notes: tables.notes.length,
  cards: tables.cards.length,
  reviews: tables.review_logs.length,
  collections: tables.collections.length,
})

/**
 * "A person has read this" is the course's own word (R7.2.4), and a file can be written by anyone. So it is taken
 * only for an item that the course here holds in the same words with the same claim.
 */
async function withoutClaims(conn: Conn, rows: Row[]): Promise<Row[]> {
  const claims = (row: Row) => readJson(NoteData, String(row.data)).detail.readBy !== undefined
  const own = new Map((await conn.all<Row>(sql`SELECT content_key, data FROM notes WHERE origin = 'supplied'`)).map((r) => [r.content_key, r.data]))
  return rows.map((row) => {
    let next = row
    if (claims(row) && (row.content_key === null || own.get(row.content_key) !== row.data)) {
      const data = readJson(NoteData, String(row.data))
      delete data.detail.readBy
      next = { ...next, data: writeJson(NoteData, data), review_status: 'needs-review' }
    }
    if (typeof next.pending_update === 'string') {
      const waiting = readJson(PendingUpdate, next.pending_update)
      if (waiting.detail.readBy !== undefined) {
        delete waiting.detail.readBy
        next = { ...next, pending_update: writeJson(PendingUpdate, { ...waiting, reviewStatus: 'needs-review' }) }
      }
    }
    return next
  })
}

async function planVire(conn: Conn, source: string): Promise<Plan> {
  const problems: Problem[] = []
  const read = readVire(source, problems)
  const tables: Tables = { ...read, notes: await withoutClaims(conn, read.notes) }
  // A file whose notes are all here already has nothing to put in the place of anything.
  const noteIds = new Set((await conn.all<{ id: string }>(sql`SELECT id FROM notes`)).map((r) => r.id))
  const pristine = tables.notes.some((r) => !noteIds.has(r.id as string)) && (await isPristine(conn))
  let adding: Tables
  let adopted: { id: string; from: Row }[] = []
  let introduced: { id: string; at: number }[] = []
  let revived: Revived = { notes: [], cards: [] }
  if (pristine) {
    adding = tables
    // If the file lacks some of what is here, the sync must run again at the next start and put it back.
    const keys = new Set([...tables.notes, ...tables.collections].map((r) => r.content_key))
    const here = await conn.all<{ content_key: string | null }>(sql`SELECT content_key FROM notes UNION ALL SELECT content_key FROM collections`)
    if (here.some((r) => r.content_key !== null && !keys.has(r.content_key)))
      adding = { ...tables, settings: tables.settings.filter((r) => r.key !== 'content') }
  } else ({ rows: adding, adopted, introduced, revived } = await onlyNew(conn, tables, problems))

  const [before, add] = [tally(tables), tally(adding)]
  add.notes += revived.notes.length
  add.cards += revived.cards.length
  const skip = before.notes - add.notes + before.cards - add.cards + before.reviews - add.reviews + before.collections - add.collections
  const sample = adding.cards.slice(0, 5).map((r) => ({
    front: CardPrompt.parse(JSON.parse(r.prompt as string)).text,
    back: CardAnswer.parse(JSON.parse(r.answer as string)).display,
  }))
  const preview = { kind: 'vire' as const, add, skip, problems, sample, columns: [], chosen: null, extras: [], marked: 0, fresh: pristine }
  const ids = Object.values(adding).map((rows) => rows.map((r) => r.id ?? r.key ?? '').join())
  return {
    preview,
    token: sha(JSON.stringify([sha(source), pristine, ids, adopted.map((a) => a.id), revived])),
    async apply(tx) {
      // Read before it is replaced: the course was here already, so undoing the import must leave it.
      const had = pristine ? await suppliedHere(tx) : null
      const keyOf = new Map(adding.notes.map((n) => [n.id, n.content_key]))
      if (pristine) {
        for (const name of SUPPLIED) await tx.run(sql`DELETE FROM ${sql.identifier(name)}`)
        for (const row of adding.settings) await tx.run(sql`DELETE FROM settings WHERE key = ${row.key}`)
        await tx.run(sql`DELETE FROM settings WHERE key = 'content'`)
        // Nothing has been reviewed here, so no log names an epoch.
        await tx.run(sql`DELETE FROM study_epochs`)
      }
      await insertAll(tx, adding)
      const inserted: ImportedIds = {
        noteIds: [...adding.notes.filter((r) => !had?.notes.has(r.content_key)).map((r) => String(r.id)), ...revived.notes],
        cardIds: [...adding.cards.filter((r) => !had?.cards.has(cardSpot(keyOf.get(r.note_id), r))).map((r) => String(r.id)), ...revived.cards],
        collectionIds: adding.collections.filter((r) => r.origin === 'user').map((r) => String(r.id)),
      }
      if (pristine) return inserted
      await tx.run(sql`UPDATE notes SET deleted_at = NULL WHERE id IN (SELECT value FROM json_each(${JSON.stringify(revived.notes)}))`)
      await tx.run(sql`UPDATE cards SET deleted_at = NULL WHERE id IN (SELECT value FROM json_each(${JSON.stringify(revived.cards)}))`)
      for (const { id: noteId, at } of introduced) {
        await tx.run(sql`UPDATE notes SET introduced_at = COALESCE(introduced_at, ${at}) WHERE id = ${noteId}`)
      }
      for (const { id: cardId, from } of adopted) {
        const changes = sql.join(SCHEDULE_COLUMNS.map((c) => {
          const column = sql.identifier(c)
          // Suspended on either side stays suspended: importing never brings back a card the user put away here.
          return c === 'suspended_at' ? sql`${column} = COALESCE(${column}, ${from[c] ?? null})` : sql`${column} = ${from[c] ?? null}`
        }), sql`, `)
        // The version goes up, so that a grade from a tab that holds the card as it was is refused.
        await tx.run(sql`UPDATE cards SET ${changes}, version = version + 1 WHERE id = ${cardId}`)
      }
      // The file's state may have been worked out with other weights than the ones in use here.
      const given = [...new Set(adding.review_logs.map((r) => r.card_id as string))]
      if (given.length > 0) await replayCards(tx, false, given)
      return inserted
    },
  }
}

// ---- CSV and Anki text ----

type Record_ = { line: number; cells: string[] }

/** RFC 4180 with any one-character separator. A quote counts only at the start of a cell. */
export function parseDelimited(source: string, separator: string, maxRows = MAX_TEXT_ROWS): Record_[] {
  const out: Record_[] = []
  let cells: string[] = []
  let line = 1
  let start = 1
  let total = 0
  let i = 0
  while (i < source.length) {
    let cell = ''
    if (source[i] === '"') {
      for (i++; ; i++) {
        const quote = source.indexOf('"', i)
        if (quote < 0) throw new Refused(`The quoted text that starts on line ${line} is never closed.`)
        const part = source.slice(i, quote)
        cell += part
        line += part.split('\n').length - 1
        i = quote + 1
        if (source[i] !== '"') break
        cell += '"'
      }
    }
    let end = i
    while (end < source.length && source[end] !== separator && source[end] !== '\n' && source[end] !== '\r') end++
    cell += source.slice(i, end)
    cells.push(cell)
    if (++total > MAX_CELLS) throw new Refused('The file has too many cells.')
    i = end
    if (source[i] === separator) {
      i++
      // A separator at the very end means one more, empty, cell.
      if (i === source.length) cells.push('')
      else continue
    } else if (source[i] === '\r' && source[i + 1] === '\n') i += 2
    else i++
    if (cells.length > 1 || cells[0] !== '') out.push({ line: start, cells })
    if (out.length > maxRows) throw new Refused(`The file has more than ${maxRows} rows. Split it.`)
    cells = []
    start = ++line
  }
  if (cells.length > 0) out.push({ line: start, cells })
  return out
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[^<]*(?:<(?!\/\1)[^<]*)*<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>|<\/(div|p|li|tr|h\d)\s*>/gi, '\n')
    .replace(/<\/?[a-z!][^<>]*>/gi, '')
    .replace(/\[sound:[^\]\n]*\]/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? all
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
    })
    .replace(/\n{2,}/g, '\n')
}

const SEPARATORS: Record<string, string> = { comma: ',', semicolon: ';', tab: '\t', space: ' ', pipe: '|', colon: ':' }
const ANKI_HEADER = /^#(separator|html|tags|columns|notetype|deck|notetype column|deck column|tags column|guid column):/i
const FRONT = ['front', 'question', 'term', 'word']
const BACK = ['back', 'answer', 'definition', 'meaning', 'translation']

export function textKind(name: string, source: string): 'vire' | 'csv' | 'anki' {
  const start = source.slice(0, 200).replace(/^\uFEFF/, '').trimStart()
  // One made for Vire says so in its first row, whatever a spreadsheet called the file.
  const names = (start.split(/[\r\n]/, 1)[0] ?? '').split(/[,;\t]/).map((c) => c.replace(/"/g, '').trim().toLowerCase())
  if (names.includes('word') && names.includes('meaning')) return 'csv'
  if (start.startsWith('{') || /\.json$/i.test(name)) return 'vire'
  return ANKI_HEADER.test(start) || (/\.txt$/i.test(name) && source.includes('\t')) ? 'anki' : 'csv'
}

/** The separator the first line has most of, outside quotes. */
function findSeparator(source: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let quoted = false
  for (let i = 0; i < source.length && i < 100_000; i++) {
    const c = source[i] as string
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) break
    else if (!quoted && c in counts) counts[c] = (counts[c] as number) + 1
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ','
}

type Table = { records: Record_[]; columns: string[]; defaults: Columns; html: boolean | null }

function readTable(kind: 'csv' | 'anki', source: string): Table {
  let body = source.replace(/^\uFEFF/, '')
  const headers = new Map<string, string>()
  let skipped = 0
  if (kind === 'anki') {
    let at = 0
    while (body[at] === '#') {
      const end = body.indexOf('\n', at)
      const line = body.slice(at, end < 0 ? body.length : end).replace(/\r$/, '')
      const colon = line.indexOf(':')
      if (colon > 0) headers.set(line.slice(1, colon).toLowerCase(), line.slice(colon + 1))
      at = end < 0 ? body.length : end + 1
      if (++skipped > 20) break
    }
    body = body.slice(at)
  }
  const named = headers.get('separator')
  const separator = named === undefined ? (kind === 'anki' ? '\t' : findSeparator(body)) : (SEPARATORS[named.trim().toLowerCase()] ?? named[0] ?? '\t')
  const records = parseDelimited(body, separator).map((r) => ({ line: r.line + skipped, cells: r.cells }))
  const width = records.slice(0, 1000).reduce((n, r) => Math.max(n, r.cells.length), 0)
  if (width > 51) throw new Refused('The file has more than 51 columns.')

  const meta = new Set(['notetype column', 'deck column', 'tags column', 'guid column'].map((h) => Number(headers.get(h) ?? 0) - 1))
  const usable = [...Array(width).keys()].filter((i) => !meta.has(i))
  let defaults = { front: usable[0] ?? 0, back: usable[1] ?? 1, header: false }
  let columns = [...Array(width).keys()].map((i) => `Column ${i + 1}`)
  const listed = headers.get('columns')?.split(separator)
  if (listed) columns = columns.map((c, i) => listed[i]?.slice(0, 100) ?? c)

  const first = records[0]?.cells.map((c) => c.trim().toLowerCase()) ?? []
  const [front, back] = [first.findIndex((c) => FRONT.includes(c)), first.findIndex((c) => BACK.includes(c))]
  if (kind === 'csv' && front >= 0 && back >= 0) {
    defaults = { front, back, header: true }
  }
  const html = headers.get('html')?.trim().toLowerCase()
  return { records, columns, defaults, html: html === 'true' ? true : html === 'false' || kind === 'csv' ? false : null }
}

/**
 * A CSV file whose header names `word` and `meaning` is one made for Vire, by hand from the template or by
 * an AI from the instructions (server/import-help.server.ts). It may have these columns as well, in any order.
 */
export const EXTRA_COLUMNS = ['level', 'note', 'example', 'spoken example', 'example meaning'] as const
type Extra = (typeof EXTRA_COLUMNS)[number]
export const NOTE_LIMIT = 900
export const CELL_LIMIT = 600

/** `B1` alone counts as its first step. */
function readLevel(text: string): Cefr | null {
  const level = text.toUpperCase().replace(',', '.')
  return Cefr.safeParse(level).data ?? Cefr.safeParse(`${level}.1`).data ?? null
}

export type TextInput = { name: string; text: string; columns: Columns | null; track: Track; deck: string | null }

const baseName = (name: string) => (name.split(/[\\/]/).pop() ?? '').replace(/\.[a-z0-9]{1,5}$/i, '').trim()

async function planText(conn: Conn, kind: 'csv' | 'anki', input: TextInput, now: number): Promise<Plan> {
  const table = readTable(kind, input.text)
  const chosen = input.columns ?? table.defaults
  const named = chosen.header ? table.records.shift() : undefined
  if (named) table.columns = table.columns.map((c, i) => named.cells[i]?.slice(0, 100) ?? c)
  const headings = named?.cells.map((c) => c.trim().toLowerCase()) ?? []
  // Also with the two sides swapped by hand, to be asked the meaning first.
  const [wordAt, meaningAt] = [headings.indexOf('word'), headings.indexOf('meaning')]
  const swapped = chosen.front === meaningAt && chosen.back === wordAt
  const made = kind === 'csv' && wordAt >= 0 && meaningAt >= 0 && (swapped || (chosen.front === wordAt && chosen.back === meaningAt))
  const extras = made ? EXTRA_COLUMNS.filter((name) => headings.includes(name)) : []
  const problems: Problem[] = []
  const have = new Set(
    (
      await conn.all<{ front: string; back: string }>(sql`
        SELECT json_extract(c.prompt, '$.text') AS front, json_extract(c.answer, '$.display') AS back
        FROM cards c JOIN notes n ON n.id = c.note_id
        WHERE n.track = ${input.track} AND c.deleted_at IS NULL AND n.deleted_at IS NULL
      `)
    ).map((r) => JSON.stringify([r.front, r.back])),
  )

  const items: { front: string; back: string; extra: Partial<Record<Extra, string>>; cefr: Cefr | null }[] = []
  let skip = 0
  let marked = 0
  for (const { line, cells } of table.records) {
    // Rows a spreadsheet left empty.
    if (cells.every((c) => c.trim() === '')) continue
    // The examples in the template.
    if (made && cells[wordAt]?.trimStart().startsWith('#')) {
      marked++
      continue
    }
    const read = (i: number, limit = CELL_LIMIT): string | null => {
      let value = cells[i] ?? ''
      if (value.length > 5000) return null
      if (kind === 'csv') value = unescapeFormula(value)
      // Without a header saying so, a tag is taken for HTML only if it looks like one.
      else if (table.html !== false) value = htmlToText(value)
      value = value.normalize('NFC').trim()
      return value.length >= 1 && value.length <= limit && !value.includes('\0') && value.isWellFormed() ? value : null
    }
    if (/\{\{c\d+::/.test(cells.join(' '))) {
      note(problems, line, 'Anki cloze notes are not imported.')
      continue
    }
    const [front, back] = [read(chosen.front), read(chosen.back)]
    if (front === null || back === null) {
      note(problems, line, 'The front or the back is empty, longer than 600 characters or cannot be saved.')
      continue
    }
    // What a file saved in an old encoding makes of ä and ö.
    if (made && `${front}${back}`.includes('\uFFFD')) {
      note(problems, line, 'Letters such as ä were damaged when the file was saved. Save it as CSV UTF-8.')
      continue
    }
    const key = JSON.stringify([front, back])
    if (have.has(key)) {
      skip++
      continue
    }
    have.add(key)
    const extra: Partial<Record<Extra, string>> = {}
    for (const name of extras) {
      const at = headings.indexOf(name)
      if ((cells[at] ?? '').trim() === '') continue
      const value = read(at, name === 'note' ? NOTE_LIMIT : CELL_LIMIT)
      if (value === null) note(problems, line, `Added without its ${name}, which is too long or cannot be saved.`)
      else if (value.includes('\uFFFD')) note(problems, line, `Added without its ${name}: letters such as ä were damaged when the file was saved. Save it as CSV UTF-8.`)
      else if (name === 'spoken example' && input.track === 'en') note(problems, line, 'Added without its spoken example, which only Finnish has.')
      else extra[name] = value
    }
    const cefr = extra.level === undefined ? null : readLevel(extra.level)
    if (extra.level !== undefined && cefr === null) note(problems, line, `Added without a level, because “${extra.level.slice(0, 30)}” is not one. Use A1, A2, B1, B2, C1 or C2.`)
    if (!extra.example && (extra['spoken example'] || extra['example meaning'])) note(problems, line, 'Added without its spoken example or example meaning, because it has no example.')
    items.push({ front, back, extra, cefr })
  }

  const title = (input.deck ?? (baseName(input.name) || 'Imported')).slice(0, 200)
  // `all`, because drizzle's `get` of a raw query throws when there is no row.
  const [deck] = await conn.all<{ id: string }>(sql`
    SELECT id FROM collections WHERE origin = 'user' AND kind = 'deck' AND track = ${input.track} AND title = ${title} ORDER BY id LIMIT 1
  `)
  const preview = {
    kind,
    add: { notes: items.length, cards: items.length, reviews: 0, collections: deck || items.length === 0 ? 0 : 1 },
    skip,
    problems,
    sample: items.slice(0, 5).map(({ front, back }) => ({ front, back })),
    extras: [...extras],
    marked,
    columns: table.columns,
    chosen,
    fresh: false,
  }
  return {
    preview,
    // Not the deck: the preview is made before it has a name.
    token: sha(JSON.stringify([sha(input.text), chosen, input.track, items.length, skip])),
    async apply(tx) {
      if (items.length === 0) return { noteIds: [], cardIds: [], collectionIds: [] }
      const insertedNotes: string[] = []
      const insertedCards: string[] = []
      const insertedCollections: string[] = []
      let deckId = deck?.id
      if (deckId === undefined) {
        deckId = uuidv7()
        insertedCollections.push(deckId)
        const last = await tx.get<{ n: number }>(sql`SELECT coalesce(max(position), 0) AS n FROM collections`)
        await tx.insert(t.collections).values({
          id: deckId,
          kind: 'deck',
          track: input.track,
          title,
          position: (last?.n ?? 0) + 1,
          origin: 'user',
          startedAt: now,
        })
      }
      const start = await tx.get<{ n: number }>(sql`SELECT coalesce(max(position) + 1, 0) AS n FROM collection_notes WHERE collection_id = ${deckId}`)
      const scheduler = await createScheduler({ ...DEFAULT_SETTINGS, weights: null })
      const state = scheduler.newState(now)
      const source = `Imported from ${input.name}`.slice(0, 600)
      for (let from = 0; from < items.length; from += INSERT_ROWS) {
        const part = items.slice(from, from + INSERT_ROWS).map(({ front, back, extra, cefr }) => {
          const examples = extra.example
            ? [{ standard: extra.example, spoken: extra['spoken example'] ?? null, regional: null, gloss: extra['example meaning'] ?? null }]
            : []
          const detail = { ...NO_DETAIL, nuance: extra.note ?? null, examples }
          return { front, back, cefr, detail, noteId: uuidv7(), cardId: uuidv7() }
        })
        for (const p of part) {
          insertedNotes.push(p.noteId)
          insertedCards.push(p.cardId)
        }
        await tx.insert(t.notes).values(
          part.map(({ front, back, cefr, detail, noteId }) => ({
            id: noteId,
            track: input.track,
            kind: /\s/.test(swapped ? back : front) ? ('phrase' as const) : ('word' as const),
            lemma: swapped ? back : front,
            cefr,
            data: writeJson(NoteData, { ...noteData(swapped ? front : back, detail), text: `${swapped ? front : back} ${noteData(null, detail).text}`.trim() }),
            origin: 'user' as const,
            source,
            licence: 'not stated',
            reviewStatus: 'needs-review' as const,
          })),
        )
        await tx.insert(t.collectionNotes).values(part.map((p, i) => ({ collectionId: deckId, noteId: p.noteId, position: (start?.n ?? 0) + from + i })))
        await tx.insert(t.cards).values(
          part.map(({ front, back, detail, noteId, cardId }) => ({
            ...state,
            id: cardId,
            noteId,
            mode: 'flip' as const,
            // The meanings of a file made for Vire are in English. Of any other file that is not known.
            prompt: writeJson(CardPrompt, {
              lang: made && swapped ? 'en' : input.track,
              instruction: made && !swapped ? 'What does this mean?' : 'Recall the answer.',
              text: front,
              cue: null,
              gloss: null,
            }),
            answer: writeJson(CardAnswer, {
              lang: made && !swapped ? 'en' : input.track,
              display: back,
              accept: [back],
              reject: [],
              lemma: null,
              features: null,
              form: null,
              note: detail.nuance === null ? null : { text: detail.nuance, contrast: null },
              examples: detail.examples,
            }),
          })),
        )
      }
      return { noteIds: insertedNotes, cardIds: insertedCards, collectionIds: insertedCollections }
    },
  }
}

/** Reads and checks the whole file. Writes nothing. */
export async function planImport(conn: Conn, input: TextInput, now: number): Promise<Plan> {
  const kind = textKind(input.name, input.text)
  return kind === 'vire' ? planVire(conn, input.text) : planText(conn, kind, input, now)
}
