/** The one database this process holds (architecture.md sections 1 and 3). */
import { openDatabase, type Db } from '~/db/open.server'
import { seedStarter } from '~/db/starter.server'
import { fail, ok, type Result } from '~/lib/shared/result'
import { closeDb, exitWhenOutputIsLost } from './shutdown.server'

export { closeDb }

/** Kept on globalThis, because Vite re-evaluates modules in development and the lock is per process. */
const store = globalThis as typeof globalThis & { vireDb?: Promise<Db> | undefined; vireSignals?: boolean }

async function open(): Promise<Db> {
  const db = await openDatabase()
  try {
    // Development and tests with no supplied content start with the starter notes. The real database never does.
    await seedStarter(db, Date.now())
    return db
  } catch (error) {
    await db.close()
    throw error
  }
}

/** Closing removes the lock file. The signal is then passed on, unless something else is handling it. */
function closeOnSignals() {
  if (store.vireSignals) return
  store.vireSignals = true
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void closeDb().finally(() => {
        if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
      })
    })
  }
}

/**
 * A `DataError` from src/db is written for the user and is shown as it is. Any other message may quote
 * a path or a query, so it is replaced by what to do next.
 */
export function openFailure(error: unknown, live: boolean): string {
  if (error instanceof Error && error.name === 'DataError') return error.message
  const [list, restore] = live ? ['pnpm backups', 'pnpm restore <file>'] : ['pnpm db list', 'pnpm db restore <file>']
  return `Vire could not open its data. Stop Vire and start it again. If that does not help, restore a copy: ${list} shows them, ${restore} restores one.`
}

export async function studyDb(): Promise<Result<Db>> {
  closeOnSignals()
  // The plugin has done this already in the build. This covers any server started without it.
  exitWhenOutputIsLost()
  const opening = (store.vireDb ??= open())
  try {
    return ok(await opening)
  } catch (error) {
    // Forget the failure, so that the next request tries again.
    if (store.vireDb === opening) store.vireDb = undefined
    console.error(JSON.stringify({ fn: 'openDatabase', name: error instanceof Error ? error.name : 'unknown', code: 'unavailable' }))
    return fail('unavailable', openFailure(error, process.env.VIRE_MODE === 'live'))
  }
}
