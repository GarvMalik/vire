/** A Nitro plugin, listed in vite.config.ts, so that this is in place before the first request. */
import { logNamesOnly } from './quiet-log.server'
import { exitWhenOutputIsLost } from './shutdown.server'

export default function atStart(): void {
  exitWhenOutputIsLost()
  // Development keeps full errors in the terminal.
  if (process.env.NODE_ENV !== 'development') logNamesOnly()
}
