/**
 * The server functions behind `TransferApi` (src/lib/shared/transfer.ts). This module exports exactly those,
 * and nothing else. Reads are GET and writes are POST. 
 * Previews are reads, but POST, so that a file never travels in a URL.
 */
import { createServerFn } from '@tanstack/react-start'
import type { BackupInput, PreviewImportInput, RestoreInput, RunImportInput, UndoImportInput } from '~/lib/shared/transfer'
import * as handlers from './transfer-handlers.server'
import { unchecked } from './server-fn.server'

export const listBackups = createServerFn({ method: 'GET' })
  .handler(handlers.listBackups)

export const previewImport = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof PreviewImportInput>)
  .handler(handlers.previewImport)

export const runImport = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof RunImportInput>)
  .handler(handlers.runImport)

export const makeBackup = createServerFn({ method: 'POST' })
  .handler(handlers.makeBackup)

export const previewRestore = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof BackupInput>)
  .handler(handlers.previewRestore)

export const restoreBackup = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof RestoreInput>)
  .handler(handlers.restoreBackup)

export const listImportBatches = createServerFn({ method: 'GET' })
  .handler(handlers.listImportBatches)

export const undoImport = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof UndoImportInput>)
  .handler(handlers.undoImport)
