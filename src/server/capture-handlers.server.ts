/** What each capture server function does, apart from the transport. */
import * as database from '~/db/capture-service.server'
import type { Db } from '~/db/open.server'
import { createCaptureService, type CaptureStore } from '~/lib/ai/capture.server'
import { modelsFromEnv } from '~/lib/ai/provider.server'
import { AcceptInput, RecogniseInput } from '~/lib/shared/capture'
import { IdInput } from '~/lib/shared/library'
import type { Result } from '~/lib/shared/result'
import { studyDb } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

async function withDb<T>(work: (db: Db) => Promise<Result<T>>): Promise<Result<T>> {
  const db = await studyDb()
  return db.ok ? work(db.data) : db
}

export const captureStore = (using: typeof withDb): CaptureStore => ({
  create: (input, now) => using((db) => database.createCapture(db, input, now)),
  update: (change, now) => using((db) => database.updateCapture(db, change, now)),
  get: (input, now) => using((db) => database.getCapture(db, input, now)),
  open: (now) => using((db) => database.openCaptures(db, null, now)),
  discard: (input, now) => using((db) => database.discardCapture(db, input, now)),
  accept: (input, now) => using((db) => database.acceptCapture(db, input, now)),
})

const service = createCaptureService({ store: captureStore(withDb), models: modelsFromEnv })

export const recognise = handle('recognise', RecogniseInput, (input) => service.recognise(input))
export const enrich = handle('enrich', IdInput, (input) => service.enrich(input))
export const accept = handle('accept', AcceptInput, (input) => service.accept(input))
export const discard = handle('discard', IdInput, (input) => service.discard(input))
export const listOpen = handleNoInput('listOpen', () => service.listOpen())
