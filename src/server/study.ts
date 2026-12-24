/**
 * The server functions behind `StudyApi` (src/lib/shared/study-api.ts). This module exports exactly
 * those, and nothing else. Reads are GET and writes are POST.
 * checkAnswer is a read, but POST, so that typed text never travels in a URL.
 */
import { createServerFn } from '@tanstack/react-start'
import type { Settings } from '~/lib/shared/scheduling'
import type { CauseInput, RetryInput } from '~/lib/shared/remediation'
import type { BuryInput, CardInput, CheckInput, ContrastInput, EditCardInput, GradeInput, MarkIntroducedInput, ScopedStudyInput, SessionInput, SwapInput, UndoInput } from '~/lib/shared/study'
import { unchecked } from './server-fn.server'
import * as handlers from './study-handlers.server'

export const getToday = createServerFn({ method: 'GET' })
  .handler(handlers.getToday)
export const startSession = createServerFn({ method: 'POST' })
  .handler(handlers.startSession)
export const getSession = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof SessionInput>)
  .handler(handlers.getSession)
export const getCard = createServerFn({ method: 'GET' })
  .validator(unchecked<typeof CardInput>)
  .handler(handlers.getCard)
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
export const startContrast = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof ContrastInput>)
  .handler(handlers.startContrast)
export const startScopedSession = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof ScopedStudyInput>)
  .handler(handlers.startScopedSession)
export const buryCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof BuryInput>)
  .handler(handlers.buryCard)
export const markIntroduced = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof MarkIntroducedInput>)
  .handler(handlers.markIntroduced)
export const swapCard = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SwapInput>)
  .handler(handlers.swapCard)
export const chooseCause = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof CauseInput>)
  .handler(handlers.chooseCause)
export const finishRemediation = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof RetryInput>)
  .handler(handlers.finishRemediation)
