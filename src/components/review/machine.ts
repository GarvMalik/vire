/** The review view's state. Pure, so that every path through a grade can be tested. */
import type { AppError } from '~/lib/shared/result'
import { LEARN_AHEAD_MS, type Grade } from '~/lib/shared/scheduling'
import type { AnswerCheck, GradeInput, SessionView, StudyCard } from '~/lib/shared/study'

export const GRADE_WORDS: Record<Grade, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

export type Typed = { text: string; check: AnswerCheck | null; checking: boolean }

export type Pending = {
  input: GradeInput
  /** What was on screen when the grade was given, to put back if saving fails. */
  card: StudyCard
  typed: Typed | null
  before: SessionView
  status: 'saving' | 'failed'
}

/** A grade given while the previous one was still being saved. It is for this card at this version only. */
export type Queued = { grade: Grade; cardId: string; version: number; durationMs: number }

export type Notice =
  | { kind: 'graded'; grade: Grade; inMs: number }
  | { kind: 'failed'; message: string }
  | { kind: 'info'; message: string }

export type Ready = {
  status: 'ready'
  view: SessionView
  card: StudyCard | null
  revealed: boolean
  typed: Typed | null
  pending: Pending | null
  queued: Queued | null
  /** An undo that the server has not answered yet, or did not answer. Nothing else is saved until it does. */
  undo: { attemptId: string; status: 'sending' | 'failed' } | null
  notice: Notice | null
  /** Goes up each time a card is put in front of the user, so that focus can follow. */
  turn: number
}

export type ReviewState = { status: 'loading' } | { status: 'error'; message: string } | Ready

export type Action =
  | { type: 'load' }
  | { type: 'loaded'; view: SessionView; notice?: Notice }
  | { type: 'loadFailed'; error: AppError }
  | { type: 'reveal' }
  | { type: 'submit'; text: string }
  | { type: 'checked'; cardId: string; check: AnswerCheck | null }
  | { type: 'grade'; input: GradeInput }
  | { type: 'queue'; grade: Grade; durationMs: number }
  | { type: 'unqueue' }
  | { type: 'retry' }
  | { type: 'gradeSaved'; attemptId: string; view: SessionView }
  | { type: 'gradeFailed'; attemptId: string; error: AppError }
  | { type: 'undo' }
  | { type: 'undone'; view: SessionView }
  | { type: 'undoFailed'; error: AppError }
  | { type: 'retryUndo' }
  | { type: 'edited'; card: StudyCard }

export const initialState: ReviewState = { status: 'loading' }

const present = (view: SessionView, turn: number, notice: Notice | null): Ready => ({
  status: 'ready',
  view,
  card: view.current,
  revealed: false,
  typed: null,
  pending: null,
  queued: null,
  undo: null,
  notice,
  turn,
})

/** A grade can be given: the answer is showing. While the previous one is being saved, it waits its turn. */
export function canGrade(state: ReviewState, grade: Grade): boolean {
  if (state.status !== 'ready' || !state.card || state.undo) return false
  // A failed grade can only be sent again as it was: it may already have been saved.
  if (state.pending?.status === 'failed') return state.pending.input.grade === grade
  return state.revealed
}

export function canUndo(state: ReviewState): boolean {
  return state.status === 'ready' && state.view.lastAttemptId !== null && !state.pending && !state.undo
}

/** Something the user did has not reached the database: a grade, a waiting grade or an undo. */
export function unsaved(state: ReviewState): boolean {
  return state.status === 'ready' && (state.pending !== null || state.queued !== null || state.undo !== null)
}

/** A save that was tried and did not work, named by what the user would call it. */
export type Failed = { kind: 'grade'; grade: Grade; word: string; lang: StudyCard['track'] } | { kind: 'undo' }

export function failedSave(state: ReviewState): Failed | null {
  if (state.status !== 'ready') return null
  if (state.undo?.status === 'failed') return { kind: 'undo' }
  if (state.pending?.status !== 'failed') return null
  const { card, input } = state.pending
  // A typed card asks with a sentence, so its answer is the word. Otherwise the word is what was asked.
  const { text, lang } = card.mode === 'typed' ? { text: card.answer.display, lang: card.answer.lang } : card.prompt
  return { kind: 'grade', grade: input.grade, word: text, lang }
}

/** What leaving the review does now. A failed save asks, so that nobody is held here (REQ-002). */
export function leaveRule(state: ReviewState): 'go' | 'wait' | 'ask' {
  if (!unsaved(state)) return 'go'
  return failedSave(state) ? 'ask' : 'wait'
}

/** After a typed answer that does not match, Again is the suggested choice. */
export function suggestedGrade(state: ReviewState): Grade | null {
  return state.status === 'ready' && state.revealed && state.typed?.check?.verdict === 'mismatch' ? 1 : null
}

export function reduce(state: ReviewState, action: Action): ReviewState {
  if (action.type === 'load') return { status: 'loading' }
  if (action.type === 'loaded') return present(action.view, state.status === 'ready' ? state.turn + 1 : 1, action.notice ?? null)
  if (action.type === 'loadFailed') return { status: 'error', message: action.error.message }
  if (state.status !== 'ready') return state

  switch (action.type) {
    case 'reveal':
      if (!state.card || state.revealed || state.typed?.checking) return state
      return { ...state, revealed: true }

    case 'submit':
      if (!state.card || state.revealed || state.typed?.checking || action.text.trim() === '') return state
      return { ...state, typed: { text: action.text, check: null, checking: true } }

    case 'checked':
      if (state.card?.id !== action.cardId || !state.typed?.checking) return state
      return { ...state, revealed: true, typed: { ...state.typed, check: action.check, checking: false } }

    case 'grade': {
      if (!state.card || state.pending || !canGrade(state, action.input.grade)) return state
      const { view, card } = state
      const next = view.upcoming
      return {
        ...state,
        // Shown at once. The server's answer replaces it if it disagrees.
        view: { ...view, current: next, upcoming: null, done: view.done + 1, remaining: card.intervals[action.input.grade] > LEARN_AHEAD_MS ? Math.max(0, view.remaining - 1) : view.remaining, lastAttemptId: null, nextDueAt: null },
        card: next,
        revealed: false,
        typed: null,
        queued: null,
        pending: { input: action.input, card, typed: state.typed, before: view, status: 'saving' },
        notice: { kind: 'graded', grade: action.input.grade, inMs: card.intervals[action.input.grade] },
        turn: state.turn + 1,
      }
    }

    // One grade waits at a time. Pressing another before it is sent changes the choice.
    case 'queue': {
      if (state.pending?.status !== 'saving' || !state.card || !canGrade(state, action.grade)) return state
      const { id: cardId, version } = state.card
      return { ...state, queued: { grade: action.grade, cardId, version, durationMs: action.durationMs } }
    }

    case 'unqueue':
      return state.queued ? { ...state, queued: null } : state

    case 'retry':
      if (state.pending?.status !== 'failed') return state
      return reduce({ ...state, pending: null, revealed: true }, { type: 'grade', input: state.pending.input })

    case 'gradeSaved': {
      if (state.pending?.input.attemptId !== action.attemptId) return state
      const shown = state.card
      const now = action.view.current
      const same = shown !== null && now !== null && shown.id === now.id && shown.version === now.version
      // A waiting grade stays only with the card and version it was given for.
      if (same) return { ...state, view: action.view, card: now, pending: null }
      const notice: Notice | null = state.queued
        ? { kind: 'info', message: `The card changed, so ${GRADE_WORDS[state.queued.grade]} was not applied to it.` }
        : state.notice
      return present(action.view, state.turn + 1, notice)
    }

    case 'gradeFailed': {
      const pending = state.pending
      if (pending?.input.attemptId !== action.attemptId) return state
      return {
        ...state,
        view: pending.before,
        card: pending.card,
        revealed: true,
        typed: pending.typed,
        pending: { ...pending, status: 'failed' },
        // The waiting grade was for a card that has left the screen. That card is graded again later.
        queued: null,
        notice: { kind: 'failed', message: action.error.message },
        turn: state.turn + 1,
      }
    }

    case 'undo': {
      const attemptId = state.view.lastAttemptId
      return attemptId !== null && canUndo(state) ? { ...state, undo: { attemptId, status: 'sending' } } : state
    }

    case 'retryUndo':
      return state.undo?.status === 'failed' ? { ...state, undo: { ...state.undo, status: 'sending' }, notice: null } : state

    case 'undone':
      return present(action.view, state.turn + 1, { kind: 'info', message: 'Grade undone.' })

    case 'undoFailed':
      if (!state.undo) return state
      return { ...state, undo: { ...state.undo, status: 'failed' }, notice: { kind: 'failed', message: action.error.message } }

    case 'edited':
      if (state.card?.id !== action.card.id) return state
      return { ...state, card: action.card, view: { ...state.view, current: action.card }, notice: { kind: 'info', message: 'Card saved.' } }
  }
}
