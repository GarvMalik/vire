/**
 * The database side of `TransferApi` (src/lib/shared/transfer.ts), except restoring, which the server
 * layer does. Exports are downloads: see `exportAs`.
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- every operation has the shape (db, input, now), used or not */
import type { z } from 'zod'
import { fail, ok, type Result } from '../lib/shared/result'
import { BackupInput, PreviewImportInput, RunImportInput, type BackupView, type ImportPreview } from '../lib/shared/transfer'
import { listBackups as copies, reviewsNewerThan, type BackupInfo } from './backup.server'
import { planImport, Refused } from './import.server'
import type { Db } from './open.server'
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
        await plan.apply(tx)
        return ok({ ...plan.preview, token })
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
  return (await copies(db.dir)).find((b) => b.name === name)
}

export function listBackups(db: Db, _input: unknown, _now: number): Promise<Result<BackupView[]>> {
  return guard(async () => ok((await copies(db.dir)).map(view)))
}

export function makeBackup(db: Db, _input: unknown, now: number): Promise<Result<BackupView[]>> {
  return guard(async () => {
    await db.backup({ kind: 'change', reason: 'manual' }, now)
    return ok((await copies(db.dir)).map(view))
  })
}

export function previewRestore(db: Db, input: z.input<typeof BackupInput>, _now: number): Promise<Result<{ newer: number }>> {
  return guard(async () => {
    const parsed = BackupInput.safeParse(input)
    if (!parsed.success) return badInput()
    const found = await backupNamed(db, parsed.data.name)
    if (!found) return fail('not_found', 'That copy is not there.')
    const newer = await reviewsNewerThan(db.dir, found.name)
    return newer === null ? fail('internal', 'The current database cannot be read, so newer reviews cannot be counted.') : ok({ newer })
  })
}
