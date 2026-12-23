import { NOT_SIGNED_IN } from '~/lib/shared/access'
import { fail, type Result } from '~/lib/shared/result'
import { askToSignIn, isSignedOut } from './sign-in'

export const UNREACHABLE = "Couldn't reach Vire. Check that it is still running, then try again."
const SIGNED_OUT = 'You are signed out. Try again to sign in.'

/** Null when the server would answer. When the session has ended, asks for the password first (REQ-028). */
export async function readyOrWhy(): Promise<string | null> {
  try {
    if (!(await isSignedOut())) return null
  } catch {
    return UNREACHABLE
  }
  return (await askToSignIn()) ? null : SIGNED_OUT
}

/**
 * A server function can also throw, for example when the app has stopped. Treat that as a value too.
 * `quiet` is for what the user did not ask for, such as sound that plays by itself: it never asks for the password.
 */
export async function call<T>(request: () => Promise<Result<T>>, { quiet = false } = {}): Promise<Result<T>> {
  try {
    return await request()
  } catch (error) {
    // Any other failure may have come after the work was done, so it is not sent again from here.
    if (!(error instanceof Error && error.message === NOT_SIGNED_IN)) return fail('unavailable', UNREACHABLE)
    if (quiet || !(await askToSignIn())) return fail('unavailable', SIGNED_OUT)
    return request().catch(() => fail('unavailable', UNREACHABLE))
  }
}
