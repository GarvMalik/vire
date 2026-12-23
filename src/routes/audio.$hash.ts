/** Saved recordings (architecture.md section 8). The request guard in src/start.ts runs first. */
import { createFileRoute } from '@tanstack/react-router'
import { serveAudio } from '~/lib/audio/serve.server'

export const Route = createFileRoute('/audio/$hash')({
  server: {
    handlers: {
      GET: ({ params, request }) => serveAudio(params.hash, request),
      HEAD: ({ params, request }) => serveAudio(params.hash, request),
    },
  },
})
