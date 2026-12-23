import type { Result } from './result'
import type { Settings } from './scheduling'
import type { AnswerCheck, EditCardInput, GradeInput, SessionView, StudyCard, TodayView, UndoInput } from './study'

/**
 * The contract between interface and server. `src/server/study.ts` exports one server function
 * under each of these names. Interface code depends on this type, so it can be built and tested
 * against a fake.
 */
export interface StudyApi {
  getToday(): Promise<Result<TodayView>>
  /** Resumes today's open session if there is one. */
  startSession(): Promise<Result<SessionView>>
  getSession(args: { data: { sessionId: string } }): Promise<Result<SessionView>>
  checkAnswer(args: { data: { cardId: string; text: string } }): Promise<Result<AnswerCheck>>
  gradeCard(args: { data: GradeInput }): Promise<Result<SessionView>>
  /** Undoing the same attempt again changes nothing and succeeds. */
  undoGrade(args: { data: UndoInput }): Promise<Result<SessionView>>
  editCard(args: { data: EditCardInput }): Promise<Result<StudyCard>>
  endSession(args: { data: { sessionId: string } }): Promise<Result<null>>
  getSettings(): Promise<Result<Settings>>
  saveSettings(args: { data: Settings }): Promise<Result<Settings>>
}
