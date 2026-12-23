/**
 * Leaving cleanly. This module imports nothing, so that it can be loaded when the server starts, and
 * it finds the database through globalThis because it may be bundled more than once.
 */
const store = globalThis as typeof globalThis & {
  vireDb?: Promise<{ close(): Promise<void> }> | undefined
  vireWatchingOutput?: boolean
}

export async function closeDb(): Promise<void> {
  const held = store.vireDb
  store.vireDb = undefined
  await (await held?.catch(() => undefined))?.close()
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
    void closeDb().finally(() => process.exit(1))
  }
  // `on`, not `once`: every later failed write needs a listener too.
  process.stdout.on('error', leave)
  process.stderr.on('error', leave)
  process.on('SIGHUP', leave)
}
