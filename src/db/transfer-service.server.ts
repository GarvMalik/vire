/**
 * The database side of `TransferApi` (src/lib/shared/transfer.ts), except restoring, which the server
 * layer does. Exports are downloads: see `exportAs`.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now), used or not */
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { z } from 'zod'
import { fail, ok, type Result } from '../lib/shared/result'
import {
  BackupInput,
  PreviewImportInput,
  RunImportInput,
  UndoImportInput,
  type BackupView,
  type ImportBatchView,
  type ImportPreview,
} from '../lib/shared/transfer'
import { listBackups as copies, reviewsNewerThan, type BackupInfo } from './backup.server'
import { planImport, Refused } from './import.server'
import type { Db } from './open.server'
import * as t from './schema'
import { badInput, guard as guardFor } from './service.server'

export { exportAs } from './export.server'

const guard = <T>(work: () => Promise<Result<T>>): Promise<Result<T>> =>
  guardFor('transfer service', async () => {
    try {
      return await work()
    } catch (error) {
      if (error instanceof Refused) return fail('invalid', error.message)
      throw error
    }
  })

export function previewImport(db: Db, input: z.input<typeof PreviewImportInput>, now: number): Promise<Result<ImportPreview>> {
  return guard(async () => {
    const parsed = PreviewImportInput.safeParse(input)
    if (!parsed.success) return badInput()
    const plan = await planImport(db.orm, { ...parsed.data, deck: null }, now)
    return ok({ ...plan.preview, token: plan.token })
  })
}

export function runImport(db: Db, input: z.input<typeof RunImportInput>, now: number): Promise<Result<ImportPreview>> {
  return guard(async () => {
    const parsed = RunImportInput.safeParse(input)
    if (!parsed.success) return badInput()
    const { token, ...data } = parsed.data
    const changed = () => fail('invalid', 'The file or your cards have changed since the preview. Look at it again.')
    if ((await planImport(db.orm, data, now)).token !== token) return changed()
    await db.backup({ kind: 'change', reason: 'import' }, now)
    return db.write(now, () =>
      db.orm.transaction(async (tx): Promise<Result<ImportPreview>> => {
        // Planned again where nothing can change meanwhile.
        const plan = await planImport(tx, data, now)
        if (plan.token !== token) return changed()
        const inserted = await plan.apply(tx)
        let batchId: string | null = null
        if (inserted.noteIds.length > 0 || inserted.cardIds.length > 0 || inserted.collectionIds.length > 0) {
          batchId = uuidv7()
          await tx.insert(t.importBatches).values({
            id: batchId,
            name: data.name,
            kind: plan.preview.kind,
            noteIds: JSON.stringify(inserted.noteIds),
            cardIds: JSON.stringify(inserted.cardIds),
            collectionIds: JSON.stringify(inserted.collectionIds),
            createdAt: now,
          })
        }
        return ok({ ...plan.preview, token, batchId })
      }),
    )
  })
}

const kindOf = (name: string): BackupView['kind'] => (name.startsWith('daily-') ? 'daily' : name === 'start.db' ? 'start' : 'change')
const view = ({ name, createdAt, reviews, newestReview }: BackupInfo): BackupView => ({
  name,
  createdAt: Math.round(createdAt),
  kind: kindOf(name),
  reviews,
  newestReview,
})

/** The listed copy of that name, so that no path from outside is ever opened. For restoring too. */
export async function backupNamed(db: Db, name: string): Promise<BackupInfo | undefined> {
  return (await copies(db.dir, db)).find((b) => b.name === name)
}

export function listBackups(db: Db, _input: unknown, _now: number): Promise<Result<BackupView[]>> {
  return guard(async () => ok((await copies(db.dir, db)).map(view)))
}

export function makeBackup(db: Db, _input: unknown, now: number): Promise<Result<BackupView[]>> {
  return guard(async () => {
    await db.backup({ kind: 'change', reason: 'manual' }, now)
    return ok((await copies(db.dir, db)).map(view))
  })
}

export function previewRestore(db: Db, input: z.input<typeof BackupInput>, _now: number): Promise<Result<{ newer: number }>> {
  return guard(async () => {
    const parsed = BackupInput.safeParse(input)
    if (!parsed.success) return badInput()
    const found = await backupNamed(db, parsed.data.name)
    if (!found) return fail('not_found', 'That copy is not there.')
    const newer = await reviewsNewerThan(db.dir, found.name, db)
    return newer === null ? fail('internal', 'The current database cannot be read, so newer reviews cannot be counted.') : ok({ newer })
  })
}

const IdList = z.array(z.string())

export function listImportBatches(db: Db, _input: unknown, _now: number): Promise<Result<ImportBatchView[]>> {
  return guard(async () => {
    const rows = await db.orm
      .select()
      .from(t.importBatches)
      .where(isNull(t.importBatches.undoneAt))
      .orderBy(desc(t.importBatches.createdAt), desc(t.importBatches.id))
      .limit(20)
    return ok(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        notes: IdList.parse(JSON.parse(r.noteIds)).length,
        cards: IdList.parse(JSON.parse(r.cardIds)).length,
        createdAt: r.createdAt,
      })),
    )
  })
}

/** B3: soft-deletes items added by an import batch while keeping later reviews on all other cards intact. */
export function undoImport(db: Db, input: z.input<typeof UndoImportInput>, now: number): Promise<Result<{ notesRemoved: number; cardsRemoved: number }>> {
  return guard(async () => {
    const parsed = UndoImportInput.safeParse(input)
    if (!parsed.success) return badInput()
    const result = await db.write(now, () =>
      db.orm.transaction(async (tx) => {
        const batch = await tx
          .select()
          .from(t.importBatches)
          .where(and(eq(t.importBatches.id, parsed.data.id), isNull(t.importBatches.undoneAt)))
          .get()
        if (!batch) return fail('not_found', 'That import is no longer available to undo.')
        const noteIds = IdList.parse(JSON.parse(batch.noteIds))
        const cardIds = IdList.parse(JSON.parse(batch.cardIds))
        const collectionIds = IdList.parse(JSON.parse(batch.collectionIds))
        let notesRemoved = 0
        let cardsRemoved = 0
        if (noteIds.length > 0) {
          const res = await tx.run(
            sql`UPDATE notes SET deleted_at = ${now} WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(${JSON.stringify(noteIds)}))`,
          )
          notesRemoved = res.rowsAffected
          const linkedCards = await tx.run(
            sql`UPDATE cards SET deleted_at = ${now} WHERE deleted_at IS NULL AND note_id IN (SELECT value FROM json_each(${JSON.stringify(noteIds)}))`,
          )
          cardsRemoved += linkedCards.rowsAffected
        }
        if (cardIds.length > 0) {
          const res = await tx.run(
            sql`UPDATE cards SET deleted_at = ${now} WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(${JSON.stringify(cardIds)}))`,
          )
          cardsRemoved += res.rowsAffected
        }
        for (const colId of collectionIds) {
          const remaining = await tx.get<{ n: number }>(
            sql`SELECT count(*) AS n FROM collection_notes cn JOIN notes n ON n.id = cn.note_id WHERE cn.collection_id = ${colId} AND n.deleted_at IS NULL`,
          )
          if ((remaining?.n ?? 0) === 0) {
            await tx.delete(t.confusionMembers).where(eq(t.confusionMembers.collectionId, colId))
            await tx.delete(t.collectionNotes).where(eq(t.collectionNotes.collectionId, colId))
            await tx.delete(t.collections).where(and(eq(t.collections.id, colId), eq(t.collections.origin, 'user')))
          }
        }
        await tx.update(t.importBatches).set({ undoneAt: now }).where(eq(t.importBatches.id, batch.id))
        return ok({ notesRemoved, cardsRemoved })
      }),
    )
    return result
  })
}
