/** What each study server function does, apart from the transport, so that it can be tested directly. */
import type { Db } from '~/db/open.server'
import * as repo from '~/db/repo.server'
import * as service from '~/db/study-service.server'
import { checkAnswer as check } from '~/lib/nlp/check-answer'
import { loadAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { fail, ok, type Result } from '~/lib/shared/result'
import { Settings } from '~/lib/shared/scheduling'
import { CheckInput, EditCardInput, GradeInput, SessionInput, UndoInput } from '~/lib/shared/study'
import { studyDb } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

async function withDb<T>(work: (db: Db, now: number) => Promise<Result<T>>): Promise<Result<T>> {
  const db = await studyDb()
  return db.ok ? work(db.data, Date.now()) : db
}

export const getToday = handleNoInput('getToday', () => withDb((db, now) => service.getToday(db, null, now)))
export const startSession = handleNoInput('startSession', () => withDb((db, now) => service.startSession(db, null, now)))
export const getSettings = handleNoInput('getSettings', () => withDb((db, now) => service.getSettings(db, null, now)))

export const getSession = handle('getSession', SessionInput, (input) => withDb((db, now) => service.getSession(db, input, now)))
export const gradeCard = handle('gradeCard', GradeInput, (input) => withDb((db, now) => service.gradeCard(db, input, now)))
export const undoGrade = handle('undoGrade', UndoInput, (input) => withDb((db, now) => service.undoGrade(db, input, now)))
export const editCard = handle('editCard', EditCardInput, (input) => withDb((db, now) => service.editCard(db, input, now)))
export const endSession = handle('endSession', SessionInput, (input) => withDb((db, now) => service.endSession(db, input, now)))
export const saveSettings = handle('saveSettings', Settings, (input) => withDb((db, now) => service.saveSettings(db, input, now)))

/** REQ-010. Without the analyser the card's own lists still work. */
export const checkAnswer = handle('checkAnswer', CheckInput, ({ cardId, text }) =>
  withDb(async (db) => {
    const card = await repo.getCard(db.orm, cardId)
    const content = card && card.deletedAt === null && card.noteDeletedAt === null ? await repo.cardContent(db.orm, cardId) : undefined
    if (!card || !content) return fail('not_found', 'That card is no longer there.')
    const analyzer = content.answer.lang === 'fi' ? await loadAnalyzer().catch(() => null) : null
    return ok(check(content.answer, text, analyzer))
  }),
)
