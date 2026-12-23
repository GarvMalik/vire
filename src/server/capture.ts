/**
 * The server functions behind `CaptureApi` (src/lib/shared/capture.ts). This module exports exactly
 * those, and nothing else. listOpen is GET; the rest write, so they are POST.
 */
import { createServerFn } from '@tanstack/react-start'
import type { AcceptInput, RecogniseInput } from '~/lib/shared/capture'
import type { IdInput } from '~/lib/shared/library'
import * as handlers from './capture-handlers.server'
import { unchecked } from './server-fn.server'

export const recognise = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof RecogniseInput>)
  .handler(handlers.recognise)
export const enrich = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.enrich)
export const accept = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof AcceptInput>)
  .handler(handlers.accept)
export const discard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.discard)
export const listOpen = createServerFn({ method: 'GET' })
  .handler(handlers.listOpen)
