import { NOT_SIGNED_IN } from '~/lib/shared/access'
import { fail, type Result } from '~/lib/shared/result'
import { askToSignIn, isSignedOut } from './sign-in'

export const UNREACHABLE = "Couldn't reach Vire. Check that it is still running, then try again."
const TIMED_OUT = 'Vire took too long to answer. Check that it is still running, then try again.'
const SIGNED_OUT = 'You are signed out. Try again to sign in.'
const READ_ONLY = 'Recovery preview is read-only. Exit preview or promote this snapshot to make changes.'
export const DEFAULT_TIMEOUT_MS = 15_000
/** For what may wait for a model or another site. The server itself gives up after 60 seconds, and says why. */
export const REMOTE_TIMEOUT_MS = 75_000
/** For what goes through the whole database or a large file, or first waits for other work to finish. */
export const LONG_TIMEOUT_MS = 5 * 60_000

const isReadOnlyError = (error: unknown): boolean => {
  if (error instanceof Response && error.status === 409) return true
  if (error instanceof Error && (error.message.includes('RECOVERY_MODE_READ_ONLY') || error.message.includes('409'))) return true
  return false
}

/** Null when the server would answer. When the session has ended, asks for the password first (REQ-028). */
export async function readyOrWhy(): Promise<string | null> {
  try {
    if (!(await isSignedOut())) return null
  } catch {
    return UNREACHABLE
  }
  return (await askToSignIn()) ? null : SIGNED_OUT
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  if (timeoutMs <= 0) return work
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    work.finally(() => {
      if (timer !== undefined) clearTimeout(timer)
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('REQUEST_TIMEOUT')), timeoutMs)
    }),
  ])
}

/**
 * A server function can also throw, for example when the app has stopped or hung (B8). Treat that as a value too.
 * `quiet` is for what the user did not ask for, such as sound that plays by itself: it never asks for the password.
 */
export async function call<T>(
  request: () => Promise<Result<T>>,
  { quiet = false, timeoutMs = DEFAULT_TIMEOUT_MS }: { quiet?: boolean; timeoutMs?: number } = {},
): Promise<Result<T>> {
  try {
    return await withTimeout(request(), timeoutMs)
  } catch (error) {
    if (error instanceof Error && error.message === 'REQUEST_TIMEOUT') return fail('unavailable', TIMED_OUT)
    if (isReadOnlyError(error)) return fail('conflict', READ_ONLY)
    // Any other failure may have come after the work was done, so it is not sent again from here.
    if (!(error instanceof Error && error.message === NOT_SIGNED_IN)) return fail('unavailable', UNREACHABLE)
    if (quiet || !(await askToSignIn())) return fail('unavailable', SIGNED_OUT)
    return withTimeout(request(), timeoutMs).catch((retryError: unknown) =>
      retryError instanceof Error && retryError.message === 'REQUEST_TIMEOUT' ? fail('unavailable', TIMED_OUT) : fail('unavailable', UNREACHABLE),
    )
  }
}
