/** The one database this process holds (architecture.md sections 1 and 3). */
import { openDatabase, type Db } from '~/db/open.server'
import { asReadOnlyDb, exitRecoveryPreview, type RecoveryHandle } from '~/db/recovery.server'
import { seedStarter } from '~/db/starter.server'
import { fail, ok, type Result } from '~/lib/shared/result'
import { closeDb, exitWhenOutputIsLost } from './shutdown.server'

export { closeDb }

type RecoverySlot = RecoveryHandle & { close(): void }

/** Kept on globalThis, because Vite re-evaluates modules in development and the lock is per process. */
const store = globalThis as typeof globalThis & {
  vireDb?: Promise<Db> | undefined
  vireRecovery?: RecoverySlot | null | undefined
  vireSignals?: boolean
}

export function activeRecovery(): RecoveryHandle | null {
  return store.vireRecovery ?? null
}

export function isRecoveryActive(): boolean {
  return store.vireRecovery != null
}

export function setRecoveryHandle(handle: RecoveryHandle | null): void {
  if (store.vireRecovery && store.vireRecovery !== handle) {
    exitRecoveryPreview(store.vireRecovery)
  }
  store.vireRecovery = handle ? Object.assign(handle, { close: () => exitRecoveryPreview(handle) }) : null
}

async function open(): Promise<Db> {
  const db = await openDatabase()
  try {
    // Development and tests with no supplied content start with the starter notes. Blank profiles and live DBs never do.
    if (db.seeded) await seedStarter(db, Date.now())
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

/**
 * A restore replaces the database under everyone's feet, so it runs alone (REQ-020). Every other use
 * of the database is counted, and waits while a restore runs.
 */
type Gate = { users: number; closed: Promise<void> | undefined; drained: (() => void) | undefined }
const gates = globalThis as typeof globalThis & { vireGate?: Gate }
const gate = (): Gate => (gates.vireGate ??= { users: 0, closed: undefined, drained: undefined })

/** How long a restore waits for work in hand, such as a slow download, before it gives up. */
const DRAIN_MS = 30_000

/** Holds restores off until the returned function is called. Calling it again does nothing. */
export async function useDatabase(): Promise<() => void> {
  const held = gate()
  while (held.closed) await held.closed
  held.users++
  let released = false
  return () => {
    if (released) return
    released = true
    if (--held.users === 0) held.drained?.()
  }
}

/** The database for one piece of work. In Recovery Mode, serves the read-only scratch preview DB. */
export async function withDb<T>(work: (db: Db, now: number) => Promise<Result<T>>): Promise<Result<T>> {
  const release = await useDatabase()
  try {
    const preview = activeRecovery()
    if (preview) return await work(asReadOnlyDb(preview), Date.now())
    const db = await studyDb()
    return db.ok ? await work(db.data, Date.now()) : db
  } finally {
    release()
  }
}

/**
 * Closes the current live DB connection cleanly (checkpointing WAL and releasing the lock) and
 * opens the currently active profile generation from profiles.json. Call only inside `withDbAlone`.
 */
export async function reopenActiveProfile(now: number): Promise<Result<Db>> {
  const current = store.vireDb
  store.vireDb = undefined
  if (current) {
    const db = await current.catch(() => undefined)
    if (db) await db.close(now)
  }
  return studyDb()
}

/** For work that nothing else may overlap. */
export async function withDbAlone<T>(work: (db: Db, now: number) => Promise<Result<T>>, drainMs = DRAIN_MS): Promise<Result<T>> {
  const held = gate()
  if (held.closed) return fail('unavailable', 'A restore is already running.')
  let open = () => {}
  held.closed = new Promise<void>((resolve) => (open = resolve))
  let timer: NodeJS.Timeout | undefined
  try {
    if (held.users > 0) {
      const quiet = await new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), drainMs)
        held.drained = () => resolve(true)
      })
      if (!quiet) return fail('unavailable', 'Something is still reading or writing your data, such as a download. Try again when it has finished.')
    }
    const db = await studyDb()
    return db.ok ? await work(db.data, Date.now()) : db
  } finally {
    clearTimeout(timer)
    held.drained = undefined
    held.closed = undefined
    open()
  }
}
