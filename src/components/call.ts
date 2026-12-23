import { fail, type Result } from '~/lib/shared/result'

/** A server function can also throw, for example when the app has stopped. Treat that as a value too. */
export async function call<T>(request: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await request()
  } catch {
    return fail('unavailable', "Couldn't reach Vire. Check that it is still running, then try again.")
  }
}
