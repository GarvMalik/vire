import type { Result } from './result'
import type { CauseInput, CauseResult, RetryInput, RetryResult } from './remediation'
import type { Settings } from './scheduling'
import type { AnswerCheck, AudioDrillInput, AudioDrillView, BuryInput, BuryResult, EditCardInput, GradeInput, LogAudioDrillInput, MarkIntroducedInput, ScopedStudyInput, SessionView, StudyCard, TodayView, UndoInput } from './study'

/**
 * The contract between interface and server. `src/server/study.ts` exports one server function
 * under each of these names. Interface code depends on this type, so it can be built and tested
 * against a fake.
 */
export interface StudyApi {
  getToday(): Promise<Result<TodayView>>
  /** Resumes today's open session if there is one. */
  startSession(): Promise<Result<SessionView>>
  /** Starts or resumes a single-chapter or single-pack session (Lane A scheduled or Lane B cram, R8.2.2-R8.2.3). */
  startScopedSession(args: { data: ScopedStudyInput }): Promise<Result<SessionView>>
  /** Resumes today's open drill of this set if there is one. */
  startContrast(args: { data: { setId: string } }): Promise<Result<SessionView>>
  /** Buries a card (and optionally its note siblings) for N study days without changing FSRS state (R8.2.4). */
  buryCard(args: { data: BuryInput }): Promise<Result<BuryResult>>
  /** Marks a note as introduced without writing review_logs or mutating FSRS state (R8.2b.3). */
  markIntroduced(args: { data: MarkIntroducedInput }): Promise<Result<SessionView>>
  swapCard(args: { data: { sessionId: string; cardId: string } }): Promise<Result<SessionView>>
  getSession(args: { data: { sessionId: string } }): Promise<Result<SessionView>>
  /** One card as it is now. `not_found` once it is deleted or suspended. */
  getCard(args: { data: { cardId: string } }): Promise<Result<StudyCard>>
  checkAnswer(args: { data: { cardId: string; text: string } }): Promise<Result<AnswerCheck>>
  gradeCard(args: { data: GradeInput }): Promise<Result<SessionView>>
  /** Undoing the same attempt again changes nothing and succeeds. */
  undoGrade(args: { data: UndoInput }): Promise<Result<SessionView>>
  /** After Again: a slip or a gap in the rule (REQ-007). */
  chooseCause(args: { data: CauseInput }): Promise<Result<CauseResult>>
  /** Records the corrected answer, or that the step was skipped. Never changes the schedule. */
  finishRemediation(args: { data: RetryInput }): Promise<Result<RetryResult>>
  editCard(args: { data: EditCardInput }): Promise<Result<StudyCard>>
  endSession(args: { data: { sessionId: string } }): Promise<Result<null>>
  getSettings(): Promise<Result<Settings>>
  saveSettings(args: { data: Settings }): Promise<Result<Settings>>
  /** Loads sequential prompt/answer pairs for a Hands-Free Audio-Only Drill (R8.4.5). */
  getAudioDrill(args: { data: AudioDrillInput }): Promise<Result<AudioDrillView>>
  /** Logs an audio-drill listen strictly to practice_logs without touching FSRS state (R8.4.5). */
  logAudioDrill(args: { data: LogAudioDrillInput }): Promise<Result<null>>
}
