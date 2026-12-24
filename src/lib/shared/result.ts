/** Expected failures travel as values, so the interface has to handle them. */
export type ErrorCode =
  | 'not_found'
  | 'stale_card' // changed since it was read; reload it
  | 'session_closed'
  | 'conflict' // e.g. RECOVERY_MODE_READ_ONLY
  | 'invalid'
  | 'unavailable' // needs a key, a network or a local program that is missing
  | 'internal'

export type AppError = { code: ErrorCode; message: string }
export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError }

export const ok = <T>(data: T): Result<T> => ({ ok: true, data })
export const fail = (code: ErrorCode, message: string): Result<never> => ({ ok: false, error: { code, message } })
