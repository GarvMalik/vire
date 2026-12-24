/** What each server function of `TransferApi` does, apart from the transport. */
import { reviewsNewerThan } from '~/db/backup.server'
import { syncContent } from '~/db/content.server'
import * as transfer from '~/db/transfer-service.server'
import { fail, ok } from '~/lib/shared/result'
import { BackupInput, PreviewImportInput, RestoreInput, RunImportInput, UndoImportInput } from '~/lib/shared/transfer'
import { withDb, withDbAlone } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

export const listBackups = handleNoInput('listBackups', () => withDb((db, now) => transfer.listBackups(db, null, now)))
export const makeBackup = handleNoInput('makeBackup', () => withDb((db, now) => transfer.makeBackup(db, null, now)))
export const previewImport = handle('previewImport', PreviewImportInput, (input) => withDb((db, now) => transfer.previewImport(db, input, now)))
export const runImport = handle('runImport', RunImportInput, (input) => withDb((db, now) => transfer.runImport(db, input, now)))
export const previewRestore = handle('previewRestore', BackupInput, (input) => withDb((db, now) => transfer.previewRestore(db, input, now)))
export const listImportBatches = handleNoInput('listImportBatches', () => withDb((db, now) => transfer.listImportBatches(db, null, now)))
export const undoImport = handle('undoImport', UndoImportInput, (input) => withDb((db, now) => transfer.undoImport(db, input, now)))

const logFailure = (fn: string, error: unknown) => console.error(JSON.stringify({ fn, name: error instanceof Error ? error.name : 'unknown', code: 'internal' }))

/**
 * REQ-020. Runs alone, so that the number checked is still the number when the copy goes in.
 * `db.restore` saves a copy of the present state, closes, swaps the files and reopens, and puts the
 * old files back if the copy cannot be used.
 */
export const restoreBackup = handle('restoreBackup', RestoreInput, ({ name, newer }) =>
  withDbAlone(async (db, now) => {
    const found = await transfer.backupNamed(db, name)
    if (!found) return fail('not_found', 'That copy is not there.')
    const have = await reviewsNewerThan(db.dir, found.name, db)
    if (have === null) return fail('internal', 'The current database cannot be read. Stop Vire and restore from the command line.')
    if (have !== newer) return fail('invalid', `There are now ${have} reviews newer than that copy, not ${newer}. Nothing was restored.`)
    try {
      await db.restore(found.name, now)
    } catch (error) {
      logFailure('restoreBackup', error)
      const why = error instanceof Error && error.name === 'DataError' ? `${error.message} ` : ''
      return fail('internal', `That copy could not be restored. ${why}Your data is as it was.`)
    }
    // An older copy may hold older supplied content. Studying what it holds beats failing the restore.
    // A blank profile has no supplied content, and must not get any.
    if (db.seeded) await syncContent(db, now).catch((error: unknown) => logFailure('syncContent', error))
    return ok(null)
  }),
)
