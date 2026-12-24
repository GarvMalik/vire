/**
 * The server functions behind `LibraryApi` (src/lib/shared/library.ts). This module exports exactly
 * those, and nothing else. Reads are GET and writes are POST.
 * listNotes is a read, but POST, so that a search never travels in a URL.
 */
import { createServerFn } from '@tanstack/react-start'
import type {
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
import type { ExerciseInput } from '~/lib/shared/practice'
import * as handlers from './library-handlers.server'
import { unchecked } from './server-fn.server'

export const listCollections = createServerFn({ method: 'GET' })
  .handler(handlers.listCollections)

export const getChapter = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.getChapter)

export const getPack = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.getPack)

export const startCollection = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof StartCollectionInput>)
  .handler(handlers.startCollection)

export const listNotes = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof ListNotesInput>)
  .handler(handlers.listNotes)

export const getNote = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.getNote)

export const markDoubt = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof MarkDoubtInput>)
  .handler(handlers.markDoubt)

export const listDoubtful = createServerFn({ method: 'GET' })
  .handler(handlers.listDoubtful)

export const chooseVersion = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof ChooseVersionInput>)
  .handler(handlers.chooseVersion)

export const listConfusionSets = createServerFn({ method: 'GET' })
  .handler(handlers.listConfusionSets)

export const createCollection = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof CreateCollectionInput>)
  .handler(handlers.createCollection)

export const updateCollection = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof UpdateCollectionInput>)
  .handler(handlers.updateCollection)

export const setMembership = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof MembershipInput>)
  .handler(handlers.setMembership)

export const saveConfusionSet = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SaveSetInput>)
  .handler(handlers.saveConfusionSet)

export const editNote = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof EditNoteInput>)
  .handler(handlers.editNote)

export const addCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof AddCardInput>)
  .handler(handlers.addCard)

export const deleteNote = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.deleteNote)

export const restoreNote = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.restoreNote)

export const deleteCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.deleteCard)

export const restoreCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.restoreCard)

/** POST, so that what was typed is not in an address. */
export const checkExercise = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof ExerciseInput>)
  .handler(handlers.checkExercise)

export const deleteCollection = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.deleteCollection)
