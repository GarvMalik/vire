/**
 * Leaving cleanly. This module imports nothing, so that it can be loaded when the server starts, and
 * it finds the database through globalThis because it may be bundled more than once.
 */
type GateLike = { users: number; closed: Promise<void> | undefined; drained: (() => void) | undefined }
const store = globalThis as typeof globalThis & {
  vireDb?: Promise<{ close(): Promise<void> }> | undefined
  vireRecovery?: { close(): void } | null | undefined
  vireGate?: GateLike
  vireWatchingOutput?: boolean
}

/** Drains in-flight DB requests (bounded by `drainMs`), then checkpoints WAL and closes the client (REQ-6105). */
export async function closeDb(drainMs = 1500): Promise<void> {
  if (store.vireRecovery) {
    try {
      store.vireRecovery.close()
    } catch {
      // Best-effort scratch cleanup during shutdown.
    }
    store.vireRecovery = null
  }
  const held = store.vireDb
  if (!held) return
  const gate = store.vireGate
  if (gate && !gate.closed) {
    let release = () => {}
    gate.closed = new Promise<void>((resolve) => (release = resolve))
    if (gate.users > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, drainMs)
        const prev = gate.drained
        gate.drained = () => {
          clearTimeout(timer)
          prev?.()
          resolve()
        }
      })
    }
    store.vireDb = undefined
    try {
      await (await held.catch(() => undefined))?.close()
    } finally {
      gate.drained = undefined
      gate.closed = undefined
      release()
    }
    return
  }
  store.vireDb = undefined
  await (await held.catch(() => undefined))?.close()
}

/**
 * A closed terminal sends SIGHUP, or leaves stdout and stderr broken. An unhandled EPIPE is logged
 * by the server's own exception handler, which fails the same way and loops. So: close and exit,
 * and never log from here.
 */
export function exitWhenOutputIsLost(): void {
  if (store.vireWatchingOutput) return
  store.vireWatchingOutput = true
  let leaving = false
  const leave = () => {
    if (leaving) return
    leaving = true
    // A write that never finishes must not keep the process. The lock is removed on any exit.
    setTimeout(() => process.exit(1), 2000).unref()
    void closeDb(500).finally(() => process.exit(1))
  }
  // `on`, not `once`: every later failed write needs a listener too.
  process.stdout.on('error', leave)
  process.stderr.on('error', leave)
  process.on('SIGHUP', leave)
}
