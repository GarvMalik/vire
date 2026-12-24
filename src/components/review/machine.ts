/** The review view's state. Pure, so that every path through a grade can be tested. */
import type { AppError } from '~/lib/shared/result'
import type { CauseInput, RuleHelp } from '~/lib/shared/remediation'
import { LEARN_AHEAD_MS, type Grade } from '~/lib/shared/scheduling'
import type { AnswerCheck, GradeInput, SessionView, StudyCard } from '~/lib/shared/study'
import { shuffled } from './choices'

export const GRADE_WORDS: Record<Grade, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' }

/** `how`: picked from the options, or a rewrite that nobody but the learner can judge. Otherwise typed and checked. */
export type Typed = { text: string; check: AnswerCheck | null; checking: boolean; how?: 'chosen' | 'written' }

export type Pending = {
  input: GradeInput
  /** What was on screen when the grade was given, to put back if saving fails. */
  card: StudyCard
  typed: Typed | null
  before: SessionView
  status: 'saving' | 'failed'
  /** This grade opens the drawer once it is saved, so the card stays where it is until then. */
  drawer: boolean
}

export type Cause = CauseInput['cause']

/** What the drawer is sending. Kept whole, so that trying again sends the same thing. */
export type Step =
  | { kind: 'cause'; cause: Cause; replacementId: string }
  | { kind: 'finish'; retryText: string | null }
  | { kind: 'override' }
  | { kind: 'suspend'; cardId: string }

/** The drawer after a miss (REQ-007). The card and what was typed stay in the state around it. */
export type Miss = {
  /** The attempt the step belongs to: the Hard, if a slip replaced the Again. */
  attemptId: string
  cause: Cause | null
  /** The Again was replaced by Hard. */
  changed: boolean
  saving: Step | null
  failed: Step | null
  /** Why it failed. */
  error: string | null
  /** Closing was asked for while something is unsaved, and the user is asked first. */
  asking: boolean
  /** A corrected answer being checked, or what was found wrong with the last one. */
  retry: { status: 'checking' } | { status: 'mismatch'; reason: string | null } | null
  /** The section that explains the rule, and sentences to practise it. Null after a slip, and where the course does not say. */
  help: RuleHelp | null
  /** The corrected answer as far as it was typed when the reader left for the rule. */
  draft: string
  /** The corrected answer is saved, and a new sentence with the same rule is on screen (R7.3.4). */
  extra: boolean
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
  miss: Miss | null
  /** "My answer was right" was used on this card, so Again opens no second drawer. */
  overridden: boolean
  /** The options of a choice card, in the order they are shown. */
  options: string[]
  /** Goes up each time a card is put in front of the user, so that focus can follow. */
  turn: number
}

export type ReviewState = { status: 'loading' } | { status: 'error'; message: string } | Ready

export type Action =
  | { type: 'load' }
  | { type: 'loaded'; view: SessionView; notice?: Notice }
  | { type: 'loadFailed'; error: AppError }
  | { type: 'reveal' }
  | { type: 'submit'; text: string; how?: Typed['how'] }
  | { type: 'chooseCause'; cause: Cause; replacementId: string }
  | { type: 'causeSaved'; attemptId: string; view: SessionView; help: RuleHelp | null }
  | { type: 'retryChecking' }
  | { type: 'retryChecked'; reason: string | null }
  | { type: 'retryUnchecked'; message: string }
  | { type: 'finish'; retryText: string | null }
  | { type: 'finished' }
  | { type: 'next' }
  | { type: 'resumed'; kept: Ready; view: SessionView; card: StudyCard }
  | { type: 'override' }
  | { type: 'overridden'; view: SessionView }
  | { type: 'suspend' }
  | { type: 'suspended'; view: SessionView }
  | { type: 'stepFailed'; error: AppError }
  | { type: 'retryStep' }
  | { type: 'askClose' }
  | { type: 'stay' }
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

const optionsOf = (view: SessionView, card: StudyCard | null): string[] =>
  card?.prompt.options ? shuffled(card.prompt.options, `${view.sessionId}:${card.id}:${view.done}`) : []

/**
 * The card stays on screen in the panel while its grade is saved, and each save raises its version by one. Counted here
 * and not asked of the server: if another tab changed the card meanwhile, an edit from this one must still be refused.
 */
const raised = (card: StudyCard | null, by: number): StudyCard | null => card && { ...card, version: card.version + by }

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
  miss: null,
  overridden: false,
  options: optionsOf(view, view.current),
  turn,
})

/** A grade can be given: the answer is showing. While the previous one is being saved, it waits its turn. */
export function canGrade(state: ReviewState, grade: Grade): boolean {
  if (state.status !== 'ready' || !state.card || state.undo || state.miss) return false
  // The drawer opens when this one is saved, and the card does not take another grade meanwhile.
  if (state.pending?.drawer && state.pending.status === 'saving') return false
  // A failed grade can only be sent again as it was: it may already have been saved.
  if (state.pending?.status === 'failed') return state.pending.input.grade === grade
  return state.revealed
}

export function canUndo(state: ReviewState): boolean {
  return state.status === 'ready' && state.view.lastAttemptId !== null && !state.pending && !state.undo && !state.miss?.saving
}

/** Something the user did has not reached the database: a grade, a waiting grade or an undo. */
export function unsaved(state: ReviewState): boolean {
  if (state.status !== 'ready') return false
  return state.pending !== null || state.queued !== null || state.undo !== null || Boolean(state.miss?.saving || state.miss?.failed)
}

/** A save that was tried and did not work, named by what the user would call it. */
export type Failed = { kind: 'grade'; grade: Grade; word: string; lang: StudyCard['track'] } | { kind: 'undo' } | { kind: 'step' }

export function failedSave(state: ReviewState): Failed | null {
  if (state.status !== 'ready') return null
  if (state.undo?.status === 'failed') return { kind: 'undo' }
  if (state.miss?.failed) return { kind: 'step' }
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

/** After a typed answer that does not match, Again is the suggested choice. Not once the user has said it was right. */
export function suggestedGrade(state: ReviewState): Grade | null {
  return state.status === 'ready' && state.revealed && !state.overridden && state.typed?.check?.verdict === 'mismatch' ? 1 : null
}

/**
 * A wrong typed or chosen answer saves Again by itself (D15). Not in a drill that leaves the schedule alone: it has
 * no panel to keep the answer on screen, so Again is only suggested.
 */
export function gradesItself(state: ReviewState): boolean {
  return state.status === 'ready' && state.view.practiceMode !== 'cram' && state.revealed && !state.overridden && state.typed?.check?.verdict === 'mismatch'
}

/** "My answer was right" is offered after a mismatch, typed or chosen (D15). */
export function canOverride(state: ReviewState): boolean {
  if (state.status !== 'ready' || !state.miss || state.miss.saving || state.miss.failed || state.undo) return false
  return state.typed?.check?.verdict === 'mismatch'
}

/** The panel can be left for the rule and come back as it was: nothing is on its way, and nothing failed. */
export function canPark(state: ReviewState): state is Ready {
  return state.status === 'ready' && state.miss !== null && !state.miss.saving && !state.miss.failed && state.miss.retry?.status !== 'checking' && !state.undo
}

/** What was left for the rule is still the newest thing in the same session. */
export const canResume = (kept: Ready, view: SessionView): boolean =>
  kept.view.sessionId === view.sessionId && kept.miss !== null && kept.miss.attemptId === view.lastAttemptId

const stepping = (miss: Miss | null): miss is Miss => miss !== null && miss.saving === null

/** The drawer closes and the next card comes, with the line that says what was saved. */
function moveOn(state: Ready): Ready {
  const { card, miss, view, turn } = state
  if (!card || !miss) return state
  const grade: Grade = miss.changed ? 2 : 1
  return present(view, turn + 1, { kind: 'graded', grade, inMs: card.intervals[grade] })
}

export function reduce(state: ReviewState, action: Action): ReviewState {
  if (action.type === 'load') return { status: 'loading' }
  if (action.type === 'loaded') return present(action.view, state.status === 'ready' ? state.turn + 1 : 1, action.notice ?? null)
  if (action.type === 'resumed') {
    const back: Ready = { ...action.kept, view: action.view, turn: state.status === 'ready' ? state.turn + 1 : 1 }
    if (action.card.version === back.card?.version) return back
    // The card was edited meanwhile. What was said about the answer was said about the old one.
    const typed = back.typed?.check ? { ...back.typed, check: { ...back.typed.check, reason: null, comparison: null } } : back.typed
    return { ...(reduce({ ...back, typed }, { type: 'edited', card: action.card }) as Ready), notice: back.notice }
  }
  if (action.type === 'loadFailed') return { status: 'error', message: action.error.message }
  if (state.status !== 'ready') return state

  switch (action.type) {
    case 'reveal':
      if (!state.card || state.revealed || state.typed?.checking) return state
      return { ...state, revealed: true }

    case 'submit':
      if (!state.card || state.revealed || state.typed?.checking || action.text.trim() === '') return state
      return { ...state, typed: { text: action.text, check: null, checking: true, ...(action.how ? { how: action.how } : {}) } }

    case 'checked':
      if (state.card?.id !== action.cardId || !state.typed?.checking) return state
      return { ...state, revealed: true, typed: { ...state.typed, check: action.check, checking: false } }

    case 'grade': {
      if (!state.card || state.pending || !canGrade(state, action.input.grade)) return state
      const { view, card } = state
      const pending: Pending = { input: action.input, card, typed: state.typed, before: view, status: 'saving', drawer: action.input.grade === 1 && !state.overridden && view.practiceMode !== 'cram' }
      // Again keeps the card on screen: the drawer opens beside it.
      if (pending.drawer) return { ...state, queued: null, pending, notice: null }
      const next = view.upcoming
      return {
        ...state,
        // Shown at once. The server's answer replaces it if it disagrees.
        view: { ...view, current: next, upcoming: null, done: view.done + 1, remaining: card.intervals[action.input.grade] > LEARN_AHEAD_MS ? Math.max(0, view.remaining - 1) : view.remaining, lastAttemptId: null, nextDueAt: null },
        card: next,
        revealed: false,
        typed: null,
        queued: null,
        pending,
        overridden: false,
        options: optionsOf({ ...view, done: view.done + 1 }, next),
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
      if (state.pending.drawer) {
        const miss: Miss = { attemptId: action.attemptId, cause: null, changed: false, saving: null, failed: null, error: null, asking: false, retry: null, help: null, draft: '', extra: false }
        return { ...state, view: action.view, card: raised(state.card, 1), pending: null, queued: null, notice: null, miss }
      }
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
      const attemptId = state.miss ? state.miss.attemptId : state.view.lastAttemptId
      return attemptId !== null && canUndo(state) ? { ...state, undo: { attemptId, status: 'sending' } } : state
    }

    case 'chooseCause':
      // Chosen once: a slip has already changed the grade, and only an Again has a cause.
      if (!stepping(state.miss) || state.miss.cause || state.miss.failed || state.undo) return state
      return { ...state, miss: { ...state.miss, saving: { kind: 'cause', cause: action.cause, replacementId: action.replacementId } } }

    case 'causeSaved': {
      const step = state.miss?.saving
      if (!state.miss || step?.kind !== 'cause') return state
      const changed = action.attemptId !== state.miss.attemptId
      // A slip takes the Again back and saves a Hard: two changes of the card.
      return { ...state, view: action.view, card: raised(state.card, changed ? 2 : 0), miss: { ...state.miss, attemptId: action.attemptId, cause: step.cause, changed, saving: null, help: action.help } }
    }

    case 'retryChecking':
      if (!stepping(state.miss) || state.miss.failed || state.miss.retry?.status === 'checking') return state
      return { ...state, miss: { ...state.miss, retry: { status: 'checking' } } }

    case 'retryChecked':
      if (!state.miss || state.miss.retry?.status !== 'checking') return state
      return { ...state, miss: { ...state.miss, retry: { status: 'mismatch', reason: action.reason } } }

    case 'retryUnchecked':
      if (!state.miss || state.miss.retry?.status !== 'checking') return state
      return { ...state, miss: { ...state.miss, retry: null, error: action.message } }

    case 'finish':
      if (!stepping(state.miss) || state.miss.extra || state.miss.failed || state.undo) return state
      return { ...state, miss: { ...state.miss, saving: { kind: 'finish', retryText: action.retryText }, error: null } }

    case 'finished':
      if (!state.miss || state.miss.saving?.kind !== 'finish') return state
      // A skipped step is skipped whole.
      if (state.miss.saving.retryText === null || !state.miss.help?.next) return moveOn(state)
      return { ...state, miss: { ...state.miss, saving: null, retry: null, extra: true } }

    // The new sentence is not saved anywhere, so nothing has to be sent.
    case 'next':
      return stepping(state.miss) && state.miss.extra && !state.miss.failed && !state.undo ? moveOn(state) : state

    case 'override':
      if (!canOverride(state) || !state.miss) return state
      return { ...state, miss: { ...state.miss, saving: { kind: 'override' } } }

    case 'overridden': {
      if (state.miss?.saving?.kind !== 'override') return state
      const next = present(action.view, state.turn + 1, { kind: 'info', message: 'Grade taken back. Choose the grade yourself.' })
      // Should the session show another card, it starts hidden like any other.
      if (next.card?.id !== state.card?.id) return next
      return { ...next, revealed: true, typed: state.typed, overridden: true, options: state.options }
    }

    case 'suspend':
      if (!stepping(state.miss) || !state.card || state.miss.failed || state.undo) return state
      return { ...state, miss: { ...state.miss, saving: { kind: 'suspend', cardId: state.card.id }, error: null } }

    case 'suspended':
      if (state.miss?.saving?.kind !== 'suspend') return state
      return present(action.view, state.turn + 1, { kind: 'info', message: 'Card suspended. You can bring it back in Leeches.' })

    case 'stepFailed':
      if (!state.miss?.saving) return state
      return { ...state, miss: { ...state.miss, saving: null, failed: state.miss.saving, error: action.error.message } }

    case 'retryStep':
      if (!state.miss?.failed) return state
      return { ...state, miss: { ...state.miss, saving: state.miss.failed, failed: null, error: null, asking: false } }

    case 'askClose':
      return state.miss && (state.miss.failed || state.undo?.status === 'failed') ? { ...state, miss: { ...state.miss, asking: true } } : state

    case 'stay':
      return state.miss?.asking ? { ...state, miss: { ...state.miss, asking: false } } : state

    case 'retryUndo':
      return state.undo?.status === 'failed' ? { ...state, undo: { ...state.undo, status: 'sending' }, notice: null } : state

    case 'undone':
      return present(action.view, state.turn + 1, { kind: 'info', message: 'Grade undone.' })

    case 'undoFailed':
      if (!state.undo) return state
      return { ...state, undo: { ...state.undo, status: 'failed' }, notice: { kind: 'failed', message: action.error.message } }

    case 'edited': {
      if (state.card?.id !== action.card.id) return state
      // The server answers as outside a drill: a drill goes on hiding the chapter.
      const card = state.view.contrast ? { ...action.card, collection: null, collectionAfterReveal: state.card.collectionAfterReveal } : action.card
      const same = JSON.stringify(card.prompt.options) === JSON.stringify(state.card.prompt.options)
      const view = state.miss ? state.view : { ...state.view, current: card }
      return { ...state, card, options: same ? state.options : optionsOf(state.view, card), view, notice: { kind: 'info', message: 'Card saved.' } }
    }
  }
}
