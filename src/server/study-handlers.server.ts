/** What each study server function does, apart from the transport, so that it can be tested directly. */
import * as repo from '~/db/repo.server'
import * as service from '~/db/study-service.server'
import { checkAnswer as check } from '~/lib/nlp/check-answer'
import { loadAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { fail, ok } from '~/lib/shared/result'
import { Settings } from '~/lib/shared/scheduling'
import { CauseInput, RetryInput } from '~/lib/shared/remediation'
import { AudioDrillInput, BuryInput, CardInput, CheckInput, ContrastInput, EditCardInput, GradeInput, LogAudioDrillInput, MarkIntroducedInput, ScopedStudyInput, SessionInput, SwapInput, UndoInput } from '~/lib/shared/study'
import { withDb } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

export const getToday = handleNoInput('getToday', () => withDb((db, now) => service.getToday(db, null, now)))
export const startSession = handleNoInput('startSession', () => withDb((db, now) => service.startSession(db, null, now)))
export const getSettings = handleNoInput('getSettings', () => withDb((db, now) => service.getSettings(db, null, now)))

export const getSession = handle('getSession', SessionInput, (input) => withDb((db, now) => service.getSession(db, input, now)))
export const getCard = handle('getCard', CardInput, (input) => withDb((db, now) => service.getCard(db, input, now)))
export const gradeCard = handle('gradeCard', GradeInput, (input) => withDb((db, now) => service.gradeCard(db, input, now)))
export const undoGrade = handle('undoGrade', UndoInput, (input) => withDb((db, now) => service.undoGrade(db, input, now)))
export const editCard = handle('editCard', EditCardInput, (input) => withDb((db, now) => service.editCard(db, input, now)))
export const endSession = handle('endSession', SessionInput, (input) => withDb((db, now) => service.endSession(db, input, now)))
export const saveSettings = handle('saveSettings', Settings, (input) => withDb((db, now) => service.saveSettings(db, input, now)))

export const startContrast = handle('startContrast', ContrastInput, (input) => withDb((db, now) => service.startContrast(db, input, now)))
export const startScopedSession = handle('startScopedSession', ScopedStudyInput, (input) => withDb((db, now) => service.startScopedSession(db, input, now)))
export const buryCard = handle('buryCard', BuryInput, (input) => withDb((db, now) => service.buryCard(db, input, now)))
export const markIntroduced = handle('markIntroduced', MarkIntroducedInput, (input) => withDb((db, now) => service.markIntroduced(db, input, now)))
export const swapCard = handle('swapCard', SwapInput, (input) => withDb((db, now) => service.swapCard(db, input, now)))
export const chooseCause = handle('chooseCause', CauseInput, (input) => withDb((db, now) => service.chooseCause(db, input, now)))
export const getAudioDrill = handle('getAudioDrill', AudioDrillInput, (input) => withDb((db, now) => service.getAudioDrill(db, input, now)))
export const logAudioDrill = handle('logAudioDrill', LogAudioDrillInput, (input) => withDb((db, now) => service.logAudioDrill(db, input, now)))

const analyzerFor = async (lang: 'fi' | 'en') => (lang === 'fi' ? loadAnalyzer().catch(() => null) : null)

/** The corrected answer is checked as any answer is (REQ-007). */
export const finishRemediation = handle('finishRemediation', RetryInput, (input) =>
  withDb((db, now) =>
    service.finishRemediation(db, input, now, async (answer, typed) => check(answer, typed, await analyzerFor(answer.lang))),
  ),
)

/** REQ-010. Without the analyser the card's own lists still work. */
export const checkAnswer = handle('checkAnswer', CheckInput, ({ cardId, text }) =>
  withDb(async (db) => {
    const card = await repo.getCard(db.orm, cardId)
    const content = card && card.deletedAt === null && card.noteDeletedAt === null ? await repo.cardContent(db.orm, cardId) : undefined
    if (!card || !content) return fail('not_found', 'That card is no longer there.')
    return ok(check(content.answer, text, await analyzerFor(content.answer.lang)))
  }),
)
