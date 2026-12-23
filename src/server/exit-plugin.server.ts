/** A Nitro plugin, listed in vite.config.ts, so that this is in place before the first request. */
import { logNamesOnly } from './quiet-log.server'
import { closeDb, exitWhenOutputIsLost } from './shutdown.server'

type NitroAppLike = {
  hooks?: {
    hook?: (name: string, fn: () => Promise<void> | void) => void
  }
}

export default function atStart(nitroApp?: NitroAppLike): void {
  exitWhenOutputIsLost()
  // Nitro 3 graceful shutdown hook (REQ-6105): drains in-flight DB work, checkpoints WAL, and closes cleanly.
  nitroApp?.hooks?.hook?.('close', async () => {
    await closeDb()
  })
  // Development keeps full errors in the terminal.
  if (process.env.NODE_ENV !== 'development') logNamesOnly()
}
