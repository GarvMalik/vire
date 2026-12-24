/**
 * Loads the supplied content (src/content) into the database, by `content_key` and `content_hash`
 * (architecture.md section 3). It adds what is new, replaces what the user has not edited, keeps what
 * they have edited and stores the new version beside it, and never deletes.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { z } from 'zod'
import { readContent, type Content } from '../content/read.server'
import { CardAnswer, CardPrompt, type Track } from '../lib/shared/card'
import { ChapterBody, type ContentNote } from '../lib/shared/content'
import { DEFAULT_SETTINGS, type SchedulerState } from '../lib/shared/scheduling'
import { createScheduler } from '../lib/srs/scheduler'
import { NoteData, noteData, PackBody, PendingUpdate, readJson, writeJson } from './json.server'
import type { Db } from './open.server'
import type { Conn } from './repo.server'
import * as t from './schema'

/** Raise when the sync itself changes, so that unchanged files are read again. */
const SYNC_VERSION = 1
/** Row of `settings` that holds the hash of what was last loaded. */
const STATE_KEY = 'content'
const SyncState = z.object({ hash: z.string(), broken: z.array(z.string()) })

export type SyncReport = {
  /** `none`: there is no content. `unchanged`: the files are as last loaded. */
  status: 'none' | 'unchanged' | 'synced' | 'failed'
  added: number
  replaced: number
  /** Edited by the user, so the new version is stored beside it. */
  kept: number
  /** Cards no longer supplied. */
  retired: number
  /** One line for each file, or item, that was skipped. */
  broken: string[]
}

type Op = (conn: Conn) => Promise<unknown>
/** What a sync will do. `changes` alter rows that exist, and so call for a backup first. */
type Plan = { inserts: Op[]; changes: Op[] }

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

/** As `migrationsFolder` does: from source next to this file, in the build beside the server. */
export function contentFolder(explicit?: string): string | null {
  const given = explicit ?? (process.env.VIRE_CONTENT_DIR || undefined)
  // A folder that was asked for is the only one looked at, so that an empty one means no content.
  const candidates = given === undefined ? [] : [given]
  if (given === undefined) {
    for (let dir of [dirname(fileURLToPath(import.meta.url)), process.cwd()]) {
      for (let up = 0; up < 6; up++, dir = dirname(dir)) candidates.push(join(dir, 'content'), join(dir, 'src/content'))
    }
  }
  const found = candidates.find((c) => existsSync(join(c, 'manifest.json')))
  return found ? resolve(found) : null
}

function hashFolder(dir: string): string {
  const hash = createHash('sha256').update(`sync ${SYNC_VERSION}\n`)
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((n) => n.endsWith('.json')).sort()) {
    const bytes = readFileSync(join(dir, name))
    hash.update(`${relative(dir, join(dir, name))}\n${bytes.length}\n`).update(bytes)
  }
  return hash.digest('hex')
}

// ---- cards ----

export type StoredCard = Pick<
  typeof t.cards.$inferSelect,
  'id' | 'noteId' | 'mode' | 'prompt' | 'answer' | 'state' | 'version' | 'place' | 'suspendedAt' | 'deletedAt' | 'withdrawnAt'
>

const storedCard = {
  id: t.cards.id,
  noteId: t.cards.noteId,
  mode: t.cards.mode,
  prompt: t.cards.prompt,
  answer: t.cards.answer,
  state: t.cards.state,
  version: t.cards.version,
  place: t.cards.place,
  suspendedAt: t.cards.suspendedAt,
  deletedAt: t.cards.deletedAt,
  withdrawnAt: t.cards.withdrawnAt,
}

/**
 * Matches the supplied cards to the stored ones, so that schedules and logs stay with their card: first
 * a card of the same mode with the same text, wherever it now stands; then by mode and place.
 * A card that the user deleted takes part, so that it is known and not supplied again as a new one. It stays deleted.
 */
function planCards(plan: Plan, noteId: string, item: ContentNote, stored: readonly StoredCard[], newState: SchedulerState, now: number): number {
  const open = [...stored]
    .sort((a, b) => Number(a.withdrawnAt !== null) - Number(b.withdrawnAt !== null) || a.place - b.place || (a.id < b.id ? -1 : 1))
  const supplied = item.cards.map((c) => ({ mode: c.mode, prompt: writeJson(CardPrompt, c.prompt), answer: writeJson(CardAnswer, c.answer) }))
  const match: (StoredCard | undefined)[] = supplied.map(() => undefined)
  const taken = new Set<string>()
  const pair = (same: (s: (typeof supplied)[number], c: StoredCard) => boolean) =>
    supplied.forEach((s, i) => {
      if (match[i]) return
      const card = open.find((c) => !taken.has(c.id) && c.mode === s.mode && same(s, c))
      if (card) {
        match[i] = card
        taken.add(card.id)
      }
    })
  pair((s, c) => s.prompt === c.prompt && s.answer === c.answer)
  pair((_s, c) => c.withdrawnAt === null)

  supplied.forEach((s, place) => {
    const card = match[place]
    if (!card) {
      const id = uuidv7()
      plan.inserts.push((conn) => conn.insert(t.cards).values({ ...newState, id, noteId, place, ...s }))
      return
    }
    const rewritten = card.prompt !== s.prompt || card.answer !== s.answer
    const back = card.withdrawnAt !== null
    if (!rewritten && !back && card.place === place) return
    plan.changes.push((conn) =>
      conn
        .update(t.cards)
        .set({
          prompt: s.prompt,
          answer: s.answer,
          place,
          // Only what the withdrawal did is taken back; what the user suspended or deleted stays so.
          ...(back
            ? { withdrawnAt: null, deletedAt: card.deletedAt === card.withdrawnAt ? null : card.deletedAt, suspendedAt: card.suspendedAt === card.withdrawnAt ? null : card.suspendedAt }
            : {}),
          // An open tab holds the old text, so its grade must be refused.
          ...(rewritten || back ? { version: card.version + 1 } : {}),
        })
        .where(eq(t.cards.id, card.id)),
    )
  })

  let retired = 0
  for (const card of open) {
    if (taken.has(card.id) || card.withdrawnAt !== null || card.deletedAt !== null) continue
    retired++
    plan.changes.push((conn) =>
      conn
        .update(t.cards)
        .set({
          // A card with a history is suspended, and one without is marked deleted.
          ...(card.state !== 0 ? { suspendedAt: card.suspendedAt ?? now } : { deletedAt: now }),
          withdrawnAt: now,
          version: card.version + 1,
        })
        .where(eq(t.cards.id, card.id)),
    )
  }
  return retired
}

// ---- notes ----

const noteHash = (item: ContentNote, track: Track): string => sha(`${track} ${JSON.stringify(item)}`)

/** The item as it would hash with another word on who has read it, to tell a change of that alone from a change of the item. */
const readings = (item: ContentNote): ContentNote[] => {
  const detail = { ...item.detail }
  delete detail.readBy
  return (['reviewed', 'needs-review'] as const).map((reviewStatus) => ({ ...item, detail, reviewStatus, doubt: null }))
}

const noteColumns = (item: ContentNote, track: Track) => ({
  track,
  kind: item.kind,
  lemma: item.lemma.normalize('NFC'),
  pos: item.pos,
  cefr: item.cefr,
  data: writeJson(NoteData, noteData(item.gloss, item.detail)),
  source: item.source,
  licence: item.licence,
  reviewStatus: item.reviewStatus,
  authorDoubt: item.doubt,
  contentHash: noteHash(item, track),
  pendingUpdate: null,
})

/**
 * Puts the waiting supplied version of an edited note in its place, keeping schedules. False if nothing
 * is waiting. Call inside one transaction.
 */
export async function applyPending(conn: Conn, noteId: string, newState: SchedulerState, now: number): Promise<boolean> {
  const note = await conn.select().from(t.notes).where(eq(t.notes.id, noteId)).get()
  if (!note?.pendingUpdate) return false
  const item = readJson(PendingUpdate, note.pendingUpdate)
  const stored = await conn.select(storedCard).from(t.cards).where(eq(t.cards.noteId, noteId))
  const plan: Plan = { inserts: [], changes: [] }
  planCards(plan, noteId, item, stored, newState, now)
  plan.changes.push((c) =>
    c.update(t.notes).set({ ...noteColumns(item, note.track), contentHash: note.contentHash, editedAt: null }).where(eq(t.notes.id, noteId)),
  )
  for (const op of [...plan.inserts, ...plan.changes]) await op(conn)
  return true
}

// ---- the whole set ----

type Supplied = {
  key: string
  kind: 'chapter' | 'deck'
  track: Track
  domain: string | null
  title: string
  cefr: string | null
  body: string | null
  position: number
  notes: ContentNote[]
}

/** Chapters and packs in the manifest's order, which is the order new cards come in (REQ-024). */
function suppliedCollections(content: Content): Supplied[] {
  const keys = [...content.manifest.chapters, ...content.manifest.packs].map((e) => e.key)
  const order = new Map(keys.map((key, i) => [key, i]))
  let extra = keys.length
  const position = (key: string) => order.get(key) ?? extra++
  return [
    ...content.chapters.map((c): Supplied => ({
      key: c.key,
      kind: 'chapter',
      track: 'fi',
      domain: c.domain,
      title: c.title,
      cefr: c.cefr,
      body: writeJson(ChapterBody, c.body),
      position: position(c.key),
      notes: c.notes,
    })),
    ...content.packs.map((p): Supplied => ({
      key: p.key,
      kind: 'deck',
      track: p.track,
      domain: null,
      title: p.title,
      cefr: null,
      body: writeJson(PackBody, { intro: p.intro }),
      position: position(p.key),
      notes: p.notes,
    })),
  ]
}

async function planContent(conn: Conn, content: Content, newState: SchedulerState, now: number, report: SyncReport): Promise<Plan> {
  const plan: Plan = { inserts: [], changes: [] }
  const collections = new Map(
    (await conn.select().from(t.collections).where(isNotNull(t.collections.contentKey))).map((c) => [c.contentKey, c]),
  )
  const notes = new Map(
    (
      await conn
        .select({ id: t.notes.id, key: t.notes.contentKey, hash: t.notes.contentHash, editedAt: t.notes.editedAt, deletedAt: t.notes.deletedAt, waits: isNotNull(t.notes.pendingUpdate) })
        .from(t.notes)
        .where(isNotNull(t.notes.contentKey))
    ).map((n) => [n.key, n]),
  )
  const cards = new Map<string, StoredCard[]>()
  for (const card of await conn.select(storedCard).from(t.cards).innerJoin(t.notes, eq(t.notes.id, t.cards.noteId)).where(isNotNull(t.notes.contentKey))) {
    const list = cards.get(card.noteId)
    if (list) list.push(card)
    else cards.set(card.noteId, [card])
  }

  const collectionIds = new Map<string, string>()
  const noteIds = new Map<string, string>()
  /** For each collection in the files: which notes it lists, and where. */
  const members = new Map<string, Map<string, number>>()

  for (const supplied of suppliedCollections(content)) {
    if (collectionIds.has(supplied.key)) {
      report.broken.push(`${supplied.key}: a second chapter or pack with this key was skipped`)
      continue
    }
    const { key, notes: listed, ...columns } = supplied
    const contentHash = sha(JSON.stringify(columns))
    const stored = collections.get(key)
    const id = stored?.id ?? uuidv7()
    collectionIds.set(key, id)
    if (!stored) plan.inserts.push((c) => c.insert(t.collections).values({ ...columns, id, origin: 'supplied', contentKey: key, contentHash }))
    else if (stored.contentHash !== contentHash) {
      // Text the user has changed stays. Where it stands in the order is not theirs.
      const change = stored.editedAt === null ? columns : { position: columns.position }
      plan.changes.push((c) => c.update(t.collections).set({ ...change, contentHash }).where(eq(t.collections.id, id)))
    }

    const list = new Map<string, number>()
    members.set(id, list)
    for (const [place, item] of listed.entries()) {
      const seen = noteIds.get(item.key)
      if (seen !== undefined) {
        // A note listed twice is one note in two collections.
        list.set(seen, place)
        continue
      }
      const note = notes.get(item.key)
      const noteId = note?.id ?? uuidv7()
      noteIds.set(item.key, noteId)
      list.set(noteId, place)
      if (!note) {
        report.added++
        plan.inserts.push((c) =>
          c.insert(t.notes).values({ ...noteColumns(item, supplied.track), id: noteId, origin: 'supplied', contentKey: item.key }),
        )
        planCards(plan, noteId, item, [], newState, now)
        continue
      }
      const hash = noteHash(item, supplied.track)
      if (note.deletedAt !== null || note.hash === hash) continue
      if (note.editedAt === null) {
        report.replaced++
        plan.changes.push((c) => c.update(t.notes).set(noteColumns(item, supplied.track)).where(eq(t.notes.id, noteId)))
        report.retired += planCards(plan, noteId, item, cards.get(noteId) ?? [], newState, now)
      } else {
        // Another reading is no new version, so there is nothing to choose (R7.2.4). One that waits already gets it.
        const same = !note.waits && readings(item).some((r) => noteHash(r, supplied.track) === note.hash)
        if (!same) report.kept++
        const change = {
          contentHash: hash,
          ...(same ? {} : { pendingUpdate: writeJson(PendingUpdate, item) }),
          // The user's own words have not been read either way, so an edited item is never raised to `reviewed`.
          ...(item.reviewStatus === 'needs-review' ? { reviewStatus: item.reviewStatus } : {}),
        }
        plan.changes.push((c) => c.update(t.notes).set(change).where(eq(t.notes.id, noteId)))
      }
    }
  }

  // Membership follows the files. A note that is supplied nowhere any more stays where it was.
  const present = new Set(noteIds.values())
  const rows = await conn
    .select({ collectionId: t.collectionNotes.collectionId, noteId: t.collectionNotes.noteId, position: t.collectionNotes.position })
    .from(t.collectionNotes)
    .innerJoin(t.notes, eq(t.notes.id, t.collectionNotes.noteId))
    .where(isNotNull(t.notes.contentKey))
  const have = new Set<string>()
  for (const row of rows) {
    const list = members.get(row.collectionId)
    if (!list) continue
    const where = and(eq(t.collectionNotes.collectionId, row.collectionId), eq(t.collectionNotes.noteId, row.noteId))
    const position = list.get(row.noteId)
    have.add(`${row.collectionId} ${row.noteId}`)
    if (position === undefined) {
      if (present.has(row.noteId)) plan.changes.push((c) => c.delete(t.collectionNotes).where(where))
    } else if (position !== row.position) plan.changes.push((c) => c.update(t.collectionNotes).set({ position }).where(where))
  }
  for (const [collectionId, list] of members) {
    for (const [noteId, position] of list) {
      if (!have.has(`${collectionId} ${noteId}`)) plan.inserts.push((c) => c.insert(t.collectionNotes).values({ collectionId, noteId, position }))
    }
  }

  await planConfusion(conn, plan, content, (key) => collectionIds.get(key) ?? collections.get(key)?.id)
  return plan
}

async function planConfusion(conn: Conn, plan: Plan, content: Content, collectionId: (key: string) => string | undefined): Promise<void> {
  const sets = new Map((await conn.select().from(t.confusionSets)).map((s) => [s.contentKey, s]))
  const rows = await conn.select().from(t.confusionMembers)
  const done = new Set<string>()
  for (const set of content.confusion) {
    if (done.has(set.key)) continue
    done.add(set.key)
    const stored = sets.get(set.key)
    const setId = stored?.id ?? uuidv7()
    if (!stored) plan.inserts.push((c) => c.insert(t.confusionSets).values({ id: setId, title: set.title, contentKey: set.key }))
    else if (stored.title !== set.title) plan.changes.push((c) => c.update(t.confusionSets).set({ title: set.title }).where(eq(t.confusionSets.id, setId)))
    const wanted = [...new Set(set.members.map(collectionId).filter((id) => id !== undefined))]
    const have = rows.filter((r) => r.setId === setId).map((r) => r.collectionId)
    if (wanted.length === have.length && wanted.every((id) => have.includes(id))) continue
    const list = have.length > 0 ? plan.changes : plan.inserts
    if (have.length > 0) list.push((c) => c.delete(t.confusionMembers).where(eq(t.confusionMembers.setId, setId)))
    for (const id of wanted) list.push((c) => c.insert(t.confusionMembers).values({ setId, collectionId: id }))
  }
}

const report = (status: SyncReport['status'], broken: string[] = []): SyncReport => ({ status, added: 0, replaced: 0, kept: 0, retired: 0, broken })
const logBroken = (lines: readonly string[]) => lines.forEach((line) => console.error(`content: skipped ${line}`))

/**
 * Brings the database up to date with the supplied content, in one transaction. Does nothing, quickly,
 * when no file has changed. `beforeCommit` is for tests.
 */
export async function syncContent(db: Db, now: number, contentDir?: string, beforeCommit?: () => void): Promise<SyncReport> {
  const dir = contentFolder(contentDir)
  if (dir === null) return report('none')
  const hash = hashFolder(dir)
  const row = await db.orm.select().from(t.settings).where(eq(t.settings.key, STATE_KEY)).get()
  const last = row ? SyncState.safeParse(JSON.parse(row.value)).data : undefined
  if (last?.hash === hash) {
    logBroken(last.broken)
    return report('unchanged', last.broken)
  }

  const { content, problems } = readContent(dir)
  // One line for each file: the first thing wrong with it.
  const files = new Map<string, string>()
  for (const p of problems) {
    if (files.has(p.file) || !existsSync(join(dir, p.file))) continue
    files.set(p.file, `${p.file}: ${p.path ? `${p.path}: ` : ''}${p.message}`.slice(0, 200))
  }
  // Without the manifest there is no order, so nothing is loaded.
  if (files.has('manifest.json')) {
    logBroken([...files.values()])
    return report('failed', [...files.values()])
  }

  const result = report('synced', [...files.values()])
  const scheduler = await createScheduler({ ...DEFAULT_SETTINGS, weights: null })
  const plan = await planContent(db.orm, content, scheduler.newState(now), now, result)
  if (plan.changes.length > 0) await db.backup({ kind: 'change', reason: 'content' }, now)
  await db.write(now, () =>
    db.orm.transaction(async (tx) => {
      for (const op of [...plan.inserts, ...plan.changes]) await op(tx)
      const value = writeJson(SyncState, { hash, broken: result.broken })
      await tx.run(sql`INSERT INTO settings (key, value) VALUES (${STATE_KEY}, ${value}) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
      beforeCommit?.()
    }),
  )
  logBroken(result.broken)
  return result
}
