/** What each library server function does, apart from the transport, so that it can be tested directly. */
import * as service from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import { ChooseVersionInput, IdInput, ListNotesInput, MarkDoubtInput, StartCollectionInput } from '~/lib/shared/library'
import type { Result } from '~/lib/shared/result'
import { studyDb } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

async function withDb<T>(work: (db: Db, now: number) => Promise<Result<T>>): Promise<Result<T>> {
  const db = await studyDb()
  return db.ok ? work(db.data, Date.now()) : db
}

export const listCollections = handleNoInput('listCollections', () => withDb((db, now) => service.listCollections(db, null, now)))
export const listDoubtful = handleNoInput('listDoubtful', () => withDb((db, now) => service.listDoubtful(db, null, now)))

export const getChapter = handle('getChapter', IdInput, (input) => withDb((db, now) => service.getChapter(db, input, now)))
export const startCollection = handle('startCollection', StartCollectionInput, (input) =>
  withDb((db, now) => service.startCollection(db, input, now)),
)
export const listNotes = handle('listNotes', ListNotesInput, (input) => withDb((db, now) => service.listNotes(db, input, now)))
export const getNote = handle('getNote', IdInput, (input) => withDb((db, now) => service.getNote(db, input, now)))
export const markDoubt = handle('markDoubt', MarkDoubtInput, (input) => withDb((db, now) => service.markDoubt(db, input, now)))
export const chooseVersion = handle('chooseVersion', ChooseVersionInput, (input) =>
  withDb((db, now) => service.chooseVersion(db, input, now)),
)
