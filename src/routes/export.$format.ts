/** Exports are downloads (REQ-014). The request guard in src/start.ts runs first. */
import { createFileRoute } from '@tanstack/react-router'
import { serveExport } from '~/server/export.server'

export const Route = createFileRoute('/export/$format')({
  server: { handlers: { GET: ({ params }) => serveExport(params.format) } },
})
