/**
 * The server functions behind `LibraryApi` (src/lib/shared/library.ts). This module exports exactly
 * those, and nothing else. Reads are GET and writes are POST.
 * listNotes is a read, but POST, so that a search never travels in a URL.
 */
import { createServerFn } from '@tanstack/react-start'
import type { ChooseVersionInput, IdInput, ListNotesInput, MarkDoubtInput, StartCollectionInput } from '~/lib/shared/library'
import * as handlers from './library-handlers.server'
import { unchecked } from './server-fn.server'

export const listCollections = createServerFn({ method: 'GET' })
  .handler(handlers.listCollections)

export const getChapter = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof IdInput>)
  .handler(handlers.getChapter)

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
