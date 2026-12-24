/** `GET /export/<format>` (REQ-014, decision D16). The request guard in src/start.ts runs first. */
import { exportAs } from '~/db/transfer-service.server'
import { studyDayOf } from '~/lib/shared/day'
import { ExportFormat } from '~/lib/shared/transfer'
import { asReadOnlyDb } from '~/db/recovery.server'
import { ok } from '~/lib/shared/result'
import { activeRecovery, studyDb, useDatabase } from './db.server'

const FILES: Record<ExportFormat, { type: string; extension: string }> = {
  json: { type: 'application/json', extension: 'json' },
  markdown: { type: 'text/markdown', extension: 'md' },
  csv: { type: 'text/csv', extension: 'csv' },
  anki: { type: 'text/plain', extension: 'txt' },
}

const refuse = (status: number, message: string) =>
  new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })

const logFailure = (error: unknown) => console.error(JSON.stringify({ fn: 'export', name: error instanceof Error ? error.name : 'unknown', code: 'internal' }))

export async function serveExport(format: string, now = Date.now()): Promise<Response> {
  const parsed = ExportFormat.safeParse(format)
  if (!parsed.success) return refuse(404, 'There is no such export.')
  // Held until the last byte has gone, so that a restore cannot swap the database mid-file.
  const release = await useDatabase()
  let chunks: AsyncGenerator<string> | undefined
  try {
    // In a recovery preview, what is on screen is what is exported.
    const preview = activeRecovery()
    const db = preview ? ok(asReadOnlyDb(preview)) : await studyDb()
    if (!db.ok) {
      release()
      return refuse(503, db.error.message)
    }
    chunks = exportAs(db.data, parsed.data)
    // The first piece before answering, so that a failure is an error and not an empty download.
    let next: IteratorResult<string> | undefined = await chunks.next()
    const source = chunks
    const encoder = new TextEncoder()
    const stop = async () => {
      try {
        await source.return(undefined)
      } finally {
        release()
      }
    }
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const step: IteratorResult<string> = next ?? (await source.next())
          next = undefined
          if (step.done) {
            controller.close()
            release()
          } else controller.enqueue(encoder.encode(step.value))
        } catch (error) {
          logFailure(error)
          // A broken download, which the browser reports, and never a file that only looks whole.
          controller.error(new Error('export failed'))
          await stop()
        }
      },
      cancel: stop,
    })
    const file = FILES[parsed.data]
    return new Response(body, {
      headers: {
        'content-type': `${file.type}; charset=utf-8`,
        'content-disposition': `attachment; filename="vire-${studyDayOf(now)}.${file.extension}"`,
        'cache-control': 'no-store',
      },
    })
  } catch (error) {
    logFailure(error)
    await chunks?.return(undefined).catch(() => undefined)
    release()
    return refuse(500, 'The export could not be made. Try again.')
  }
}
