/** Messages written for the user. The server shows a `DataError` as it is, and nothing else. */
import type { Mode } from './datadir.server'

export class DataError extends Error {
  override name = 'DataError'
}

/** The data is as it was, so the message must not be followed by advice to restore an older copy. */
export class UntouchedError extends DataError {}

const DISK_FULL = 'The disk is full. Your saved reviews are safe. Free some space, then try again.'

/**
 * `error`, or a message for the user if a full disk is behind it. Libraries wrap the
 * cause, so it is looked for inside. Only codes count: a message can quote what was being saved.
 */
export function explain(error: unknown): unknown {
  for (let e = error, depth = 0; e instanceof Error && depth < 6; e = e.cause, depth++) {
    const { code, errno } = e as { code?: unknown; errno?: unknown }
    if (code === 'ENOSPC' || errno === -28 || (typeof code === 'string' && code.startsWith('SQLITE_FULL')) || e.message.startsWith('SQLITE_FULL'))
      return new UntouchedError(DISK_FULL)
  }
  return error
}

/** The commands that list and restore copies, for the data folder this mode uses. A profile besides the default one is named. */
export const restoreCommands = (mode: Mode, profileId = 'default'): { list: string; restore: string } => {
  const whose = profileId === 'default' ? '' : ` --profile=${profileId}`
  return mode === 'live'
    ? { list: `pnpm backups${whose}`, restore: `pnpm restore <file>${whose}` }
    : { list: `pnpm db list${whose}`, restore: `pnpm db restore <file>${whose}` }
}
