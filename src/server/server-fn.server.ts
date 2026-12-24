/**
 * The wrapper every server function uses:
 *
 *   export const saveSettings = createServerFn({ method: 'POST' })
 *     .validator(unchecked<typeof Settings>)
 *     .handler(handle('saveSettings', Settings, (data) => ok(...)))
 *
 * `.validator` only types the call. Parsing happens in `handle`, so that bad input comes back as a
 * `Result` failure and not as a thrown error.
 */
import type { z } from 'zod'
import { RecoveryReadOnlyError } from '~/db/recovery.server'
import { fail, type Result } from '~/lib/shared/result'
import { isRecoveryActive } from './db.server'
import { placeOf } from './quiet-log.server'

export const unchecked = <S extends z.ZodType>(input: z.input<S>): z.input<S> => input

/** Server functions permitted while Recovery Mode read-only preview is active (REQ-6306). */
const RECOVERY_ALLOWED_FNS = new Set([
  'getToday',
  'getSession',
  'getCard',
  'getSettings',
  'listCollections',
  'getChapter',
  'checkExercise',
  'getPack',
  'getNote',
  'listDoubtful',
  'listConfusionSets',
  'listOpen',
  'listNotes',
  'getMemoryStats',
  'getLifetimeMemoryStats',
  'getOptimiser',
  'listLeeches',
  'listSuspended',
  'listBackups',
  'listImportBatches',
  'getAccess',
  'listProfiles',
  'listSnapshots',
  'getRecoveryState',
  'exitRecovery',
  'promoteSnapshot',
  'speak',
])

export function recoveryReadOnlyResponse(message = 'Recovery preview is read-only. Exit preview or promote this snapshot to make changes.'): Response {
  return new Response(JSON.stringify({ ok: false, error: { code: 'RECOVERY_MODE_READ_ONLY', message } }), {
    status: 409,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

const safe = (value: unknown, pattern: RegExp, otherwise: string) =>
  typeof value === 'string' && pattern.test(value) ? value : otherwise

/** Only these fields: an error object or its message can quote the input or a key. */
function log(fn: string, error: unknown, code: string) {
  const name = safe(error instanceof Error ? error.name : null, /^[A-Za-z]{1,64}$/, 'unknown')
  console.error(JSON.stringify({ fn, name, code, at: placeOf(error) }))
}

async function settle<T>(fn: string, run: () => Result<T> | Promise<Result<T>>): Promise<Result<T>> {
  if (isRecoveryActive() && !RECOVERY_ALLOWED_FNS.has(fn)) {
    throw recoveryReadOnlyResponse()
  }
  try {
    return await run()
  } catch (error) {
    if (error instanceof RecoveryReadOnlyError) throw recoveryReadOnlyResponse(error.message)
    if (error instanceof Response) throw error
    // Database and system errors carry codes such as SQLITE_BUSY or ENOENT.
    log(fn, error, safe((error as { code?: unknown } | null)?.code, /^[A-Z][A-Z0-9_]{1,63}$/, 'internal'))
    return fail('internal', 'The server could not do that. Try again.')
  }
}

/** For a server function with input. */
export function handle<S extends z.ZodType, T>(fn: string, schema: S, run: (input: z.output<S>) => Result<T> | Promise<Result<T>>) {
  return ({ data }: { data: unknown }): Promise<Result<T>> =>
    settle(fn, () => {
      const parsed = schema.safeParse(data)
      if (parsed.success) return run(parsed.data)
      log(fn, parsed.error, 'invalid')
      return fail('invalid', 'The request was not valid.')
    })
}

/** For a server function without input. */
export function handleNoInput<T>(fn: string, run: () => Result<T> | Promise<Result<T>>) {
  return (): Promise<Result<T>> => settle(fn, run)
}
