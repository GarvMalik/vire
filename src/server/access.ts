/** The server function behind `AccessApi` (src/lib/shared/access.ts). Turning access on is left to the command, on purpose. */
import { createServerFn } from '@tanstack/react-start'
import * as handlers from './access-handlers.server'

export const getAccess = createServerFn({ method: 'GET' })
  .handler(handlers.getAccess)
