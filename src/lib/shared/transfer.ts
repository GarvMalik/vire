/** Export, import and restore (REQ-014, REQ-020). */
import { z } from 'zod'
import { Track } from './card'
import type { Result } from './result'

/**
 * Exports are downloads: GET /export/<format>, behind the same request guard as everything else.
 * `json` holds every table except the search indexes and the audio list.
 */
export const EXPORT_FORMATS = ['json', 'markdown', 'csv', 'anki'] as const
export const ExportFormat = z.enum(EXPORT_FORMATS)
export type ExportFormat = z.infer<typeof ExportFormat>

/** Longest file that is read, in characters: about 140,000 reviews. A longer history moves as a backup copy. */
export const IMPORT_LIMIT = 100_000_000
const file = { name: z.string().max(300), text: z.string().min(1).max(IMPORT_LIMIT) }
/** Which column holds what, counted from 0, for CSV and Anki text. `header`: the first row names the columns and is not a card. */
export const Columns = z.object({ front: z.number().int().min(0).max(50), back: z.number().int().min(0).max(50), header: z.boolean() })
export type Columns = z.infer<typeof Columns>
export const PreviewImportInput = z.object({ ...file, columns: Columns.nullable(), track: Track })
export const RunImportInput = z.object({
  ...file,
  columns: Columns.nullable(),
  track: Track,
  /** The deck to make for CSV and Anki text. Not used for a Vire export. */
  deck: z.string().trim().min(1).max(200).nullable(),
  /** From the preview. The import is refused if the file or the database would now give another result. */
  token: z.string().max(100),
})

export type ImportPreview = {
  kind: 'vire' | 'csv' | 'anki'
  add: { notes: number; cards: number; reviews: number; collections: number }
  /** Already there. Never updated. */
  skip: number
  /** Rows that cannot be read, or are read only in part, with their line numbers, at most 50. */
  problems: { line: number; message: string }[]
  /** The first rows as they would be saved, at most 5. */
  sample: { front: string; back: string }[]
  /** What a file made for Vire holds beside words and meanings, such as `level`. */
  extras: string[]
  /** Its rows that start with `#`, which are examples and are left out. */
  marked: number
  /** Nothing has been studied or made here yet, so the file's settings and started chapters take the place of the ones here. */
  fresh: boolean
  /** The file's columns, for choosing. Empty for a Vire export. */
  columns: string[]
  chosen: Columns | null
  token: string
  /** Set on `runImport` when rows were added, allowing non-destructive undo (B3). */
  batchId?: string | null
}

export type ImportBatchView = {
  id: string
  name: string
  kind: 'vire' | 'csv' | 'anki'
  notes: number
  cards: number
  createdAt: number
}

export const UndoImportInput = z.object({ id: z.uuid() })

export type BackupView = { name: string; createdAt: number; kind: 'daily' | 'start' | 'change'; reviews: number; newestReview: number | null }
export const BackupInput = z.object({ name: z.string().max(200) })
/** `newer` repeats the number shown to the user. If it has changed since, nothing is restored. */
export const RestoreInput = z.object({ name: z.string().max(200), newer: z.number().int().min(0) })

export interface TransferApi {
  previewImport(args: { data: z.input<typeof PreviewImportInput> }): Promise<Result<ImportPreview>>
  runImport(args: { data: z.input<typeof RunImportInput> }): Promise<Result<ImportPreview>>
  listBackups(): Promise<Result<BackupView[]>>
  makeBackup(): Promise<Result<BackupView[]>>
  /** How many reviews are newer than the copy and would no longer be in use. */
  previewRestore(args: { data: z.input<typeof BackupInput> }): Promise<Result<{ newer: number }>>
  restoreBackup(args: { data: z.input<typeof RestoreInput> }): Promise<Result<null>>
  /** B3: lists recent imports that can still be undone without losing later reviews. */
  listImportBatches(): Promise<Result<ImportBatchView[]>>
  /** B3: soft-deletes notes/cards added by an import batch while keeping later reviews on other cards intact. */
  undoImport(args: { data: z.input<typeof UndoImportInput> }): Promise<Result<{ notesRemoved: number; cardsRemoved: number }>>
}
