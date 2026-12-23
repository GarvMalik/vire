/** What the services share: expected failures as values, and the scheduler for the current settings. */
import { createScheduler, type Scheduler } from '../lib/srs/scheduler'
import { fail, type Result } from '../lib/shared/result'
import { DataError } from './errors.server'
import * as repo from './repo.server'

const schedulers = new Map<string, Promise<Scheduler>>()

export async function schedulerFor(conn: repo.Conn) {
  const [settings, personal] = [await repo.readSettings(conn), await repo.activeWeights(conn)]
  const { desiredRetention, maximumIntervalDays } = settings
  const key = `${desiredRetention}/${maximumIntervalDays}/${personal?.id ?? ''}`
  let made = schedulers.get(key)
  if (!made) {
    made = createScheduler({ desiredRetention, maximumIntervalDays, weights: personal?.weights ?? null })
    schedulers.set(key, made)
  }
  return { scheduler: await made, settings, weightsId: personal?.id ?? null }
}

export const badInput = () => fail('invalid', 'The request is not in the expected form.')

/** Unexpected errors are logged by name only: their text can hold study content. */
export async function guard<T>(service: string, work: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await work()
  } catch (error) {
    console.error(`${service}:`, error instanceof Error ? error.name : 'unknown error')
    if (error instanceof DataError) return fail('unavailable', error.message)
    return fail('internal', 'Something went wrong on the server. Try again.')
  }
}
