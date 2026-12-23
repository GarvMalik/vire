/** Files that help to make an import (REQ-014). The request guard in src/start.ts runs first. */
import { createFileRoute } from '@tanstack/react-router'
import { serveImportHelp } from '~/server/import-help.server'

export const Route = createFileRoute('/import-help/$name')({
  server: { handlers: { GET: ({ params }) => serveImportHelp(params.name) } },
})
