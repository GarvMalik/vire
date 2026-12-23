/**
 * Leeches (REQ-008): the list, the four ways of reformulating, and suspending. The same shape as the
 * other services: the database, the input and the current time, with expected failures as values.
 */
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { CardAnswer, CardPrompt } from '../lib/shared/card'
import { ReformulateInput, SuspendInput, type LeechView, type Reformulation, type SuspendedList } from '../lib/shared/remediation'
import { fail, ok, type Result } from '../lib/shared/result'
import type { SchedulerState } from '../lib/shared/scheduling'
import { readJson, writeJson } from './json.server'
import type { Db } from './open.server'
import * as repo from './repo.server'
import * as t from './schema'
import { badInput, guard as guardFor, schedulerFor } from './service.server'

const WRONG_ANSWERS = 5
const SUSPENDED_SHOWN = 50
const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => guardFor('leech service', work)
const noCard = () => fail('not_found', 'That card is no longer there.')

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now)
export function listLeeches(db: Db, _input: unknown, _now: number): Promise<Result<LeechView[]>> {
  return guard(async () => {
    const conn = db.orm
    const { scheduler } = await schedulerFor(conn)
    const out: LeechView[] = []
    for (const id of await repo.leechIds(conn)) {
      const content = await repo.cardContent(conn, id)
      if (!content) continue
      const { row } = content
      const note = await conn.select({ lemma: t.notes.lemma }).from(t.notes).where(eq(t.notes.id, row.noteId)).get()
      out.push({
        cardId: row.id,
        noteId: row.noteId,
        version: row.version,
        lemma: note?.lemma ?? '',
        track: content.track,
        collection: content.collection,
        misses: row.misses,
        s90: scheduler.s90(repo.toCard(row)),
        card: { mode: row.mode, prompt: content.prompt, answer: content.answer },
        wrongAnswers: await repo.wrongAnswers(conn, row.id, WRONG_ANSWERS),
      })
    }
    return ok(out)
  })
}

async function apply(conn: repo.Conn, card: repo.CardRow, change: Reformulation, newState: SchedulerState, now: number) {
  switch (change.kind) {
    case 'suspend':
      return { suspendedAt: card.suspendedAt ?? now }
    case 'cue':
      return { prompt: writeJson(CardPrompt, change.prompt), answer: writeJson(CardAnswer, change.answer) }
    case 'example': {
      const answer = CardAnswer.parse(JSON.parse(card.answer))
      return { answer: writeJson(CardAnswer, { ...answer, examples: [change.example, ...answer.examples].slice(0, 6) }) }
    }
    case 'split': {
      // The new cards are siblings of the old one, placed after every card of the note.
      const places = (await conn.select({ place: t.cards.place }).from(t.cards).where(eq(t.cards.noteId, card.noteId))).map((c) => c.place)
      let place = Math.max(...places)
      for (const next of change.cards)
        await conn.insert(t.cards).values({
          ...newState,
          id: uuidv7(),
          noteId: card.noteId,
          place: ++place,
          mode: next.mode,
          prompt: writeJson(CardPrompt, next.prompt),
          answer: writeJson(CardAnswer, next.answer),
        })
      return { suspendedAt: card.suspendedAt ?? now }
    }
  }
}

/**
 * Changes a leech and starts its count again, in one transaction. A change of text marks the note as
 * edited, so that a content update neither removes nor overwrites it.
 */
export function reformulate(db: Db, input: ReformulateInput, now: number): Promise<Result<null>> {
  return guard(async () => {
    const parsed = ReformulateInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { cardId, version, change } = parsed.data
    return db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const card = await repo.getCard(tx, cardId)
        if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return noCard()
        if (card.version !== version) return fail('stale_card', 'This card has changed since it was shown. It has been reloaded.')
        const { scheduler } = await schedulerFor(tx)
        const columns = await apply(tx, card, change, scheduler.newState(now), now)
        // After every earlier grade even if the clock has been set back: undo goes by this order (REQ-008).
        const newest = (await repo.cardHistory(tx, card.id)).reduce((max, log) => Math.max(max, log.reviewedAt), 0)
        await tx
          .update(t.cards)
          .set({ ...columns, misses: 0, leechAt: null, reformulatedAt: Math.max(now, newest + 1), version: card.version + 1 })
          .where(eq(t.cards.id, card.id))
        if (change.kind !== 'suspend') await tx.update(t.notes).set({ editedAt: now }).where(eq(t.notes.id, card.noteId))
        return ok(null)
      }),
    )
  })
}

/** What the user put away and can bring back. A card that left the course is not the user's to bring back. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now)
export function listSuspended(db: Db, _input: unknown, _now: number): Promise<Result<SuspendedList>> {
  return guard(async () => {
    const rows = await db.orm
      .select({ cardId: t.cards.id, noteId: t.cards.noteId, prompt: t.cards.prompt, suspendedAt: t.cards.suspendedAt, lemma: t.notes.lemma, track: t.notes.track })
      .from(t.cards)
      .innerJoin(t.notes, eq(t.notes.id, t.cards.noteId))
      .where(and(isNotNull(t.cards.suspendedAt), isNull(t.cards.withdrawnAt), isNull(t.cards.deletedAt), isNull(t.notes.deletedAt)))
      .orderBy(desc(t.cards.suspendedAt), t.cards.id)
    return ok({
      cards: rows.slice(0, SUSPENDED_SHOWN).map((r) => ({ ...r, suspendedAt: r.suspendedAt ?? 0, prompt: readJson(CardPrompt, r.prompt) })),
      total: rows.length,
    })
  })
}

export function setSuspended(db: Db, input: { cardId: string; suspended: boolean }, now: number): Promise<Result<null>> {
  return guard(async () => {
    const parsed = SuspendInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { cardId, suspended } = parsed.data
    return db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const card = await repo.getCard(tx, cardId)
        if (!card || card.deletedAt !== null || card.noteDeletedAt !== null) return noCard()
        if (!suspended && card.withdrawnAt !== null) return fail('not_found', 'This card is no longer part of the course, so it cannot be brought back.')
        if ((card.suspendedAt !== null) !== suspended)
          await tx
            .update(t.cards)
            .set({ suspendedAt: suspended ? now : null, version: card.version + 1 })
            .where(eq(t.cards.id, card.id))
        return ok(null)
      }),
    )
  })
}
