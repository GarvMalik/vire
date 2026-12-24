/**
 * The database side of quick capture (src/lib/shared/capture.ts; architecture.md section 6). A capture
 * holds the typed text and its draft. Nothing reaches `notes` until `acceptCapture`.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now), used or not */
import { asc, desc, eq, inArray, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { z } from 'zod'
import { AUDIO_CACHE_MAX_BYTES, removeRecording } from '../lib/audio/cache.server'
import { CardAnswer, CardPrompt, Track } from '../lib/shared/card'
import { AcceptInput, AnalysisPrefill, CAPTURE_LIMIT, CaptureKind, DraftNote, type CaptureView, type Suggestion } from '../lib/shared/capture'
import type { NoteView } from '../lib/shared/library'
import { fail, ok, type Result } from '../lib/shared/result'
import { normalize } from '../lib/nlp/normalize'
import { NoteData, noteData, readJson, writeJson } from './json.server'
import { noteHits, noteView } from './library-service.server'
import type { Db } from './open.server'
import * as repo from './repo.server'
import { badInput, guard as guardFor, schedulerFor } from './service.server'
import * as t from './schema'

export type CaptureLink = { url: string; title: string | null }
export type NewCapture = {
  /** Trimmed, 1 to `CAPTURE_LIMIT` characters. */
  text: string
  kind: CaptureKind
  track: Track
  /** Base forms of the words in `text`, for the duplicate search by lemma. */
  lemmas: string[]
  link?: CaptureLink | null
  /** Default `recognised`. */
  status?: CaptureView['status']
  message?: string | null
  analysis?: AnalysisPrefill | null
  source?: string | null
}
/**
 * Only what is given is changed, except that a new `text` or `kind` given without `suggestions` drops
 * the old suggestions, the status and the message.
 */
export type CaptureChange = { id: string; suggestions?: Suggestion[] } & { [K in keyof NewCapture]?: NewCapture[K] | undefined }
export type Duplicate = CaptureView['duplicates'][number]
/** `rate` is the speaking rate as a number, such as 1 or 0.8. */
export type AudioAsset = { hash: string; provider: string; voice: string; rate: number; bytes: number; createdAt: number }

/** The deck of captured items, one for each track. It comes before the supplied chapters in the queue. */
export const MY_WORDS = { title: 'My words', key: (track: Track) => `user.my-words.${track}`, position: { fi: -2, en: -1 } } as const
const MAX_DUPLICATES = 10
const SIMILAR = 0.4

const Status = z.enum(['recognised', 'manual', 'ready', 'failed'])
const FormWarning = z.object({ form: z.string().max(600), card: z.number().int().min(0).nullable(), where: z.string().max(600) })
const StoredSuggestion = z.object({ note: DraftNote, warnings: z.array(FormWarning).max(200), selected: z.array(z.boolean()).max(5) })
const Fields = z.object({
  text: z.string().trim().min(1).max(CAPTURE_LIMIT),
  kind: CaptureKind,
  track: Track,
  lemmas: z.array(z.string().max(600)).max(CAPTURE_LIMIT),
  link: z.object({ url: z.string().min(1).max(5000), title: z.string().max(600).nullable() }).nullable(),
  status: Status,
  message: z.string().max(600).nullable(),
  suggestions: z.array(StoredSuggestion).max(10),
  analysis: AnalysisPrefill.nullable().optional().default(null),
  source: z.string().max(300).nullable().optional().default(null),
})
/** `captures.draft`. */
export const Draft = Fields.pick({ track: true, lemmas: true, status: true, message: true, suggestions: true, analysis: true, source: true }).extend({
  title: z.string().nullable(),
  /** The notes that accepting made. Empty while the capture is open. */
  noteIds: z.array(z.string()).default([]),
})

type Row = typeof t.captures.$inferSelect
const OPEN = ['pending', 'ready', 'failed'] as const
const isOpen = (row: Row): boolean => (OPEN as readonly string[]).includes(row.status)
const dbStatus = (status: z.infer<typeof Status>): Row['status'] => (status === 'ready' || status === 'failed' ? status : 'pending')

const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => guardFor('capture service', work)
const noCapture = () => fail('not_found', 'That capture is no longer open.')

// ---- duplicates ----

/** As PostgreSQL's pg_trgm: each word padded with two spaces before and one after. */
function trigrams(text: string): Set<string> {
  const out = new Set<string>()
  for (const word of text.split(/[^\p{L}\p{N}]+/u)) {
    if (word === '') continue
    const padded = `  ${word} `
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3))
  }
  return out
}

function similarity(a: Set<string>, b: Set<string>): number {
  let common = 0
  for (const x of a) if (b.has(x)) common++
  return common === 0 ? 0 : common / (a.size + b.size - common)
}

async function duplicatesIn(conn: repo.Conn, input: { text: string; lemmas: string[]; track: Track }): Promise<Duplicate[]> {
  const notes = await repo.packed<{ id: string; lemma: string }>(
    conn,
    sql`SELECT json_group_array(json_array(id, lemma)) AS rows FROM notes WHERE deleted_at IS NULL AND track = ${input.track}`,
    ['id', 'lemma'],
  )
  const text = normalize(input.text)
  const lemmas = new Set(input.lemmas.map(normalize))
  const wanted = trigrams(text)
  const found: { id: string; match: Duplicate['match']; rank: number; score: number }[] = []
  for (const note of notes) {
    const lemma = normalize(note.lemma)
    const score = similarity(wanted, trigrams(lemma))
    if (lemma === text) found.push({ id: note.id, match: 'exact', rank: 0, score })
    else if (lemmas.has(lemma)) found.push({ id: note.id, match: 'lemma', rank: 1, score })
    else if (score >= SIMILAR) found.push({ id: note.id, match: 'similar', rank: 2, score })
  }
  found.sort((a, b) => a.rank - b.rank || b.score - a.score || (a.id < b.id ? -1 : 1))
  const closest = found.slice(0, MAX_DUPLICATES)
  const byId = new Map((await noteHits(conn, closest.map((f) => f.id))).map((hit) => [hit.id, hit]))
  return closest.flatMap((f) => {
    const hit = byId.get(f.id)
    return hit ? [{ ...hit, match: f.match }] : []
  })
}

/** Notes of the same track that the text may repeat, closest first. Works offline. */
export function findDuplicates(db: Db, input: { text: string; lemmas: string[]; track: Track }): Promise<Duplicate[]> {
  return duplicatesIn(db.orm, input)
}

// ---- captures ----

async function viewOf(conn: repo.Conn, row: Row): Promise<CaptureView> {
  const draft = readJson(Draft, row.draft ?? '')
  return {
    id: row.id,
    text: row.raw,
    kind: CaptureKind.parse(row.kind),
    link: row.link === null ? null : { url: row.link, title: draft.title },
    status: draft.status,
    message: draft.message,
    duplicates: await duplicatesIn(conn, { text: row.raw, lemmas: draft.lemmas, track: draft.track }),
    suggestions: draft.suggestions,
    analysis: draft.analysis ?? null,
    source: draft.source ?? null,
  }
}

const rowOf = (conn: repo.Conn, id: string) => conn.select().from(t.captures).where(eq(t.captures.id, id)).get()

export function createCapture(db: Db, input: NewCapture, now: number): Promise<Result<CaptureView>> {
  return guard(async () => {
    const parsed = Fields.safeParse({ link: null, status: 'recognised', message: null, ...input, suggestions: [] })
    if (!parsed.success) return badInput()
    const { text, kind, link, ...rest } = parsed.data
    const row: Row = {
      id: uuidv7(),
      raw: text,
      link: link?.url ?? null,
      kind,
      status: dbStatus(rest.status),
      draft: writeJson(Draft, { ...rest, title: link?.title ?? null, noteIds: [] }),
      createdAt: now,
    }
    await db.write(now, () => db.orm.insert(t.captures).values(row))
    return ok(await viewOf(db.orm, row))
  })
}

export function updateCapture(db: Db, input: CaptureChange, now: number): Promise<Result<CaptureView>> {
  return guard(async () => {
    const outcome = await db.write(now, async (): Promise<Result<Row>> => {
      const row = await rowOf(db.orm, input.id)
      if (!row || !isOpen(row)) return noCapture()
      const old = readJson(Draft, row.draft ?? '')
      const given = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)) as CaptureChange
      const anew = (given.text !== undefined && given.text.trim() !== row.raw) || (given.kind !== undefined && given.kind !== row.kind)
      const dropped = anew && given.suggestions === undefined ? { suggestions: [], status: 'recognised' as const, message: null } : {}
      const parsed = Fields.safeParse({
        text: row.raw,
        kind: row.kind,
        link: row.link === null ? null : { url: row.link, title: old.title },
        track: old.track,
        lemmas: old.lemmas,
        status: old.status,
        message: old.message,
        suggestions: old.suggestions,
        analysis: old.analysis ?? null,
        source: old.source ?? null,
        ...dropped,
        ...given,
      })
      if (!parsed.success) return badInput()
      const { text, kind, link, ...rest } = parsed.data
      const next: Row = {
        ...row,
        raw: text,
        kind,
        link: link?.url ?? null,
        status: dbStatus(rest.status),
        draft: writeJson(Draft, { ...rest, title: link?.title ?? null, noteIds: [] }),
      }
      await db.orm.update(t.captures).set(next).where(eq(t.captures.id, row.id))
      return ok(next)
    })
    return outcome.ok ? ok(await viewOf(db.orm, outcome.data)) : outcome
  })
}

export function getCapture(db: Db, input: { id: string }, _now: number): Promise<Result<CaptureView>> {
  return guard(async () => {
    const row = await rowOf(db.orm, input.id)
    return row && isOpen(row) ? ok(await viewOf(db.orm, row)) : noCapture()
  })
}

/** Captures left open, newest first. */
export function openCaptures(db: Db, _input: unknown, _now: number): Promise<Result<CaptureView[]>> {
  return guard(async () => {
    const rows = await db.orm
      .select()
      .from(t.captures)
      .where(inArray(t.captures.status, [...OPEN]))
      .orderBy(desc(t.captures.createdAt), desc(t.captures.id))
    const views: CaptureView[] = []
    for (const row of rows) {
      try {
        views.push(await viewOf(db.orm, row))
      } catch (error) {
        // One that cannot be read must not hide the others.
        console.error('open capture:', error instanceof Error ? error.name : 'unknown error')
      }
    }
    return ok(views)
  })
}

/** Discarding again, or discarding what has been accepted, changes nothing. */
export function discardCapture(db: Db, input: { id: string }, now: number): Promise<Result<null>> {
  return guard(async () =>
    db.write(now, async () => {
      const row = await rowOf(db.orm, input.id)
      if (!row) return noCapture()
      if (isOpen(row)) await db.orm.update(t.captures).set({ status: 'discarded' }).where(eq(t.captures.id, row.id))
      return ok(null)
    }),
  )
}

async function deckFor(conn: repo.Conn, track: Track, collectionId: string | null, now: number): Promise<Result<string>> {
  if (collectionId !== null) {
    const found = await conn.select().from(t.collections).where(eq(t.collections.id, collectionId)).get()
    if (!found) return fail('not_found', 'That chapter or deck does not exist.')
    return found.track === track ? ok(found.id) : fail('invalid', 'That chapter or deck is for the other language.')
  }
  const contentKey = MY_WORDS.key(track)
  await conn
    .insert(t.collections)
    .values({ id: uuidv7(), kind: 'deck', track, title: MY_WORDS.title, position: MY_WORDS.position[track], origin: 'user', contentKey, startedAt: now })
    .onConflictDoUpdate({ target: t.collections.contentKey, set: { startedAt: sql`coalesce(${t.collections.startedAt}, ${now})` } })
  const found = await conn.select({ id: t.collections.id }).from(t.collections).where(eq(t.collections.contentKey, contentKey)).get()
  if (!found) throw new Error('The deck was not saved.')
  return ok(found.id)
}

/** Adds the notes and their cards in one transaction. Accepting a capture again returns what it added. */
export function acceptCapture(db: Db, input: AcceptInput, now: number): Promise<Result<NoteView[]>> {
  return guard(async () => {
    const parsed = AcceptInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { id, notes, collectionId } = parsed.data
    const { scheduler } = await schedulerFor(db.orm)
    const outcome = await db.write(now, () =>
      db.orm.transaction(async (tx): Promise<Result<string[]>> => {
        const row = await rowOf(tx, id)
        if (!row) return noCapture()
        const draft = readJson(Draft, row.draft ?? '')
        if (row.status === 'accepted') return ok(draft.noteIds)
        if (!isOpen(row)) return noCapture()
        const decks = new Map<Track, string>()
        for (const track of new Set(notes.map((note) => note.track))) {
          const deck = await deckFor(tx, track, collectionId, now)
          if (!deck.ok) return deck
          decks.set(track, deck.data)
        }

        // What a model wrote has not been read by anyone who knows. What the user typed in is theirs.
        const fromModel = draft.status === 'ready'
        const noteIds: string[] = []
        for (const note of notes) {
          const noteId = uuidv7()
          noteIds.push(noteId)
          await tx.insert(t.notes).values({
            id: noteId,
            track: note.track,
            kind: note.kind,
            lemma: note.lemma.normalize('NFC'),
            pos: note.pos,
            cefr: note.cefr,
            data: writeJson(NoteData, noteData(note.gloss, note.detail)),
            origin: 'user',
            source: 'Captured',
            licence: 'own work',
            reviewStatus: fromModel ? 'needs-review' : 'reviewed',
            authorDoubt: fromModel ? 'Written by a model and not checked by a person.' : null,
          })
          await tx.run(sql`
            INSERT INTO collection_notes (collection_id, note_id, position)
            SELECT ${decks.get(note.track)}, ${noteId}, coalesce(max(position) + 1, 0) FROM collection_notes WHERE collection_id = ${decks.get(note.track)}
          `)
          for (const [place, card] of note.cards.entries()) {
            await tx.insert(t.cards).values({
              ...scheduler.newState(now),
              id: uuidv7(),
              noteId,
              place,
              mode: card.mode,
              prompt: writeJson(CardPrompt, card.prompt),
              answer: writeJson(CardAnswer, card.answer),
            })
          }
        }
        await tx
          .update(t.captures)
          .set({ status: 'accepted', draft: writeJson(Draft, { ...draft, noteIds }) })
          .where(eq(t.captures.id, id))
        return ok(noteIds)
      }),
    )
    if (!outcome.ok) return outcome
    const views: NoteView[] = []
    for (const noteId of outcome.data) {
      const view = await noteView(db.orm, noteId)
      if (view) views.push(view)
    }
    return ok(views)
  })
}

/** Notes that a recording has been saved. The same hash again changes nothing. */
export async function recordAudio(db: Db, asset: AudioAsset): Promise<void> {
  await db.write(asset.createdAt, () => db.orm.insert(t.audioAssets).values(asset).onConflictDoNothing())
}

/**
 * Evicts the oldest cached recordings from `audio_assets` and disk whenever total cached size
 * exceeds `maxBytes` (REQ-6403). Always retains the newest recording even if it exceeds `maxBytes`.
 */
export async function pruneAudioAssets(db: Db, dir: string, maxBytes: number = AUDIO_CACHE_MAX_BYTES): Promise<number> {
  const rows = await db.orm
    .select({ hash: t.audioAssets.hash, bytes: t.audioAssets.bytes })
    .from(t.audioAssets)
    .orderBy(asc(t.audioAssets.createdAt), asc(t.audioAssets.hash))
  let total = rows.reduce((sum, row) => sum + row.bytes, 0)
  if (total <= maxBytes || rows.length <= 1) return 0

  const evict: string[] = []
  for (let i = 0; i < rows.length - 1 && total > maxBytes; i++) {
    const row = rows[i]
    if (!row) continue
    evict.push(row.hash)
    total -= row.bytes
  }
  if (evict.length === 0) return 0

  await db.write(Date.now(), () => db.orm.delete(t.audioAssets).where(inArray(t.audioAssets.hash, evict)))
  for (const hash of evict) await removeRecording(dir, hash)
  return evict.length
}
