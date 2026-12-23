/**
 * The server functions behind `StudyApi` (src/lib/shared/study-api.ts). This module exports exactly
 * those, and nothing else. Reads are GET and writes are POST.
 * checkAnswer is a read, but POST, so that typed text never travels in a URL.
 */
import { createServerFn } from '@tanstack/react-start'
import type { Settings } from '~/lib/shared/scheduling'
import type { CheckInput, EditCardInput, GradeInput, SessionInput, UndoInput } from '~/lib/shared/study'
import { unchecked } from './server-fn.server'
import * as handlers from './study-handlers.server'

export const getToday = createServerFn({ method: 'GET' })
  .handler(handlers.getToday)
export const startSession = createServerFn({ method: 'POST' })
  .handler(handlers.startSession)
export const getSession = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof SessionInput>)
  .handler(handlers.getSession)
export const checkAnswer = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof CheckInput>)
  .handler(handlers.checkAnswer)
export const gradeCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof GradeInput>)
  .handler(handlers.gradeCard)
export const undoGrade = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof UndoInput>)
  .handler(handlers.undoGrade)
export const editCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof EditCardInput>)
  .handler(handlers.editCard)
export const endSession = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SessionInput>)
  .handler(handlers.endSession)
export const getSettings = createServerFn({ method: 'GET' })
  .handler(handlers.getSettings)
export const saveSettings = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof Settings>)
  .handler(handlers.saveSettings)
