/** Messages written for the user. The server shows a `DataError` as it is, and nothing else. */
import type { Mode } from './datadir.server'

export class DataError extends Error {
  override name = 'DataError'
}

/** The commands that list and restore copies, for the data folder this mode uses. */
export const restoreCommands = (mode: Mode): { list: string; restore: string } =>
  mode === 'live' ? { list: 'pnpm backups', restore: 'pnpm restore <file>' } : { list: 'pnpm db list', restore: 'pnpm db restore <file>' }
