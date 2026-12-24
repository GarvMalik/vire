/** What each library server function does, apart from the transport, so that it can be tested directly. */
import * as service from '~/db/library-service.server'
import {
  AddCardInput,
  ChooseVersionInput,
  CreateCollectionInput,
  EditNoteInput,
  IdInput,
  ListNotesInput,
  MarkDoubtInput,
  MembershipInput,
  SaveSetInput,
  StartCollectionInput,
  UpdateCollectionInput,
} from '~/lib/shared/library'
import { withDb } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

export const listCollections = handleNoInput('listCollections', () => withDb((db, now) => service.listCollections(db, null, now)))
export const listDoubtful = handleNoInput('listDoubtful', () => withDb((db, now) => service.listDoubtful(db, null, now)))

export const getPack = handle('getPack', IdInput, (input) => withDb((db, now) => service.getPack(db, input, now)))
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
export const listConfusionSets = handleNoInput('listConfusionSets', () => withDb((db, now) => service.listConfusionSets(db, null, now)))
export const createCollection = handle('createCollection', CreateCollectionInput, (input) =>
  withDb((db, now) => service.createCollection(db, input, now)),
)
export const updateCollection = handle('updateCollection', UpdateCollectionInput, (input) =>
  withDb((db, now) => service.updateCollection(db, input, now)),
)
export const setMembership = handle('setMembership', MembershipInput, (input) => withDb((db, now) => service.setMembership(db, input, now)))
export const saveConfusionSet = handle('saveConfusionSet', SaveSetInput, (input) =>
  withDb((db, now) => service.saveConfusionSet(db, input, now)),
)
export const editNote = handle('editNote', EditNoteInput, (input) => withDb((db, now) => service.editNote(db, input, now)))
export const addCard = handle('addCard', AddCardInput, (input) => withDb((db, now) => service.addCard(db, input, now)))
export const deleteNote = handle('deleteNote', IdInput, (input) => withDb((db, now) => service.deleteNote(db, input, now)))
export const restoreNote = handle('restoreNote', IdInput, (input) => withDb((db, now) => service.restoreNote(db, input, now)))
export const deleteCard = handle('deleteCard', IdInput, (input) => withDb((db, now) => service.deleteCard(db, input, now)))
export const restoreCard = handle('restoreCard', IdInput, (input) => withDb((db, now) => service.restoreCard(db, input, now)))
export const deleteCollection = handle('deleteCollection', IdInput, (input) => withDb((db, now) => service.deleteCollection(db, input, now)))
