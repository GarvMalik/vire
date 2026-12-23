/** The server function behind `AudioApi` (src/lib/shared/audio.ts). POST, so that text never travels in a URL. */
import { createServerFn } from '@tanstack/react-start'
import type { SpeakInput } from '~/lib/shared/audio'
import * as handlers from './audio-handlers.server'
import { unchecked } from './server-fn.server'

export const speak = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SpeakInput>)
  .handler(handlers.speak)
