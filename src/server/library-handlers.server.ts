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
import { ExerciseInput, type ExerciseCheck } from '~/lib/shared/practice'
import { checkBuild } from '~/lib/finnish/build'
import { checkAnswer } from '~/lib/nlp/check-answer'
import { loadAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { fail, ok, type Result } from '~/lib/shared/result'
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

/** REQ-035. Reads the exercise and writes nothing. Without the analyser its own lists still work (REQ-010). */
export const checkExercise = handle('checkExercise', ExerciseInput, ({ chapterId, slug, given }) =>
  withDb(async (db): Promise<Result<ExerciseCheck>> => {
    const found = await service.getExercise(db, chapterId, slug)
    if (!found.ok) return found
    const exercise = found.data
    const analyzer = await loadAnalyzer().catch(() => null)
    if (exercise.kind !== 'build') return 'text' in given ? ok({ kind: 'gap', check: checkAnswer(exercise.answer, given.text, analyzer) }) : wrongKind()
    if (!('pieces' in given)) return wrongKind()
    const check = checkBuild(exercise, given.pieces, (answer, typed) => checkAnswer(answer, typed, analyzer))
    return check ? ok({ kind: 'build', check }) : fail('invalid', 'The sentence is not complete yet.')
  }),
)
const wrongKind = () => fail('invalid', 'The request was not valid.')

export const deleteCollection = handle('deleteCollection', IdInput, (input) => withDb((db, now) => service.deleteCollection(db, input, now)))
