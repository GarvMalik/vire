import { useBlocker } from '@tanstack/react-router'
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { AppError } from '~/lib/shared/result'
import type { Grade } from '~/lib/shared/scheduling'
import type { AnswerCheck, CramPreset, GradeInput, PracticeMode, StudyCard } from '~/lib/shared/study'
import { call } from '../call'
import { memoryApi } from '../memory-client'
import { studyApi } from '../study-client'
import { canGrade, canPark, canResume, canUndo, gradesItself, GRADE_WORDS, initialState, failedSave, leaveRule, reduce, unsaved, type Action, type Cause, type Failed, type Notice, type Ready, type ReviewState, type Step } from './machine'

/** An error after which it is not known whether the write happened, so the same thing can be sent again. */
const unsure = (error: AppError) => error.code === 'unavailable' || error.code === 'internal'

/** The panel that was open when the reader went to the rule, so that the way back leads to the same card (R7.3.4). */
let parked: Ready | null = null

export type ReviewScope =
  | { kind: 'today' }
  | { kind: 'contrast'; setId: string }
  | {
      kind: 'scoped'
      collectionId: string
      practiceMode: PracticeMode
      preset?: CramPreset
      sectionIndex?: number | null
      maxNew?: number | null
      noteId?: string | null
    }

function startScope(scope: ReviewScope) {
  if (scope.kind === 'contrast') return studyApi.startContrast({ data: { setId: scope.setId } })
  if (scope.kind === 'scoped') {
    return studyApi.startScopedSession({
      data: {
        collectionId: scope.collectionId,
        practiceMode: scope.practiceMode,
        ...(scope.preset ? { preset: scope.preset } : {}),
        ...(scope.sectionIndex !== undefined ? { sectionIndex: scope.sectionIndex } : {}),
        ...(scope.maxNew !== undefined ? { maxNew: scope.maxNew } : {}),
        ...(scope.noteId !== undefined ? { noteId: scope.noteId } : {}),
      },
    })
  }
  return studyApi.startSession()
}

/** Runs Today's session, a contrast drill, or a scoped single-chapter/pack session (R8.2.2, R8.2.3, R8.3.4). */
export function useReview(scope: ReviewScope = { kind: 'today' }) {
  const [state, dispatch] = useReducer(reduce, initialState)
  const latest = useRef<ReviewState>(state)
  const shownAt = useRef(0)
  /** Undo pressed while the grade was still being saved: it runs as soon as the save is confirmed. */
  const undoAfterSave = useRef(false)
  /** The save or undo now on its way, or the last one: false if something was left unsaved or not applied. */
  const work = useRef(Promise.resolve(true))
  useLayoutEffect(() => {
    latest.current = state
  })

  const turn = state.status === 'ready' ? state.turn : 0
  useEffect(() => {
    shownAt.current = performance.now()
  }, [turn])

  const scopeKey = JSON.stringify(scope)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const load = useCallback(async (notice?: Notice) => {
    const result = await call(() => startScope(scopeRef.current))
    const kept = parked
    if (result.ok && !notice && kept?.card && canResume(kept, result.data)) {
      // It may have been edited, suspended or deleted on the page of the rule, or in another tab.
      const card = await call(() => studyApi.getCard({ data: { cardId: kept.card?.id ?? '' } }))
      if (card.ok) dispatch({ type: 'resumed', kept, view: result.data, card: card.data })
      else dispatch({ type: 'loaded', view: result.data })
    }
    else if (result.ok) dispatch(notice ? { type: 'loaded', view: result.data, notice } : { type: 'loaded', view: result.data })
    else dispatch({ type: 'loadFailed', error: result.error })
  }, [scopeKey])

  useEffect(() => {
    void load()
  }, [load])

  // Updates `latest` at once as well, so that a second key press before the next render sees it.
  const apply = useCallback((action: Action) => {
    parked = null
    latest.current = reduce(latest.current, action)
    dispatch(action)
  }, [])

  const sendUndo = useCallback(
    async (sessionId: string, attemptId: string): Promise<boolean> => {
      const result = await call(() => studyApi.undoGrade({ data: { sessionId, attemptId } }))
      if (result.ok) {
        apply({ type: 'undone', view: result.data })
        return true
      }
      const error: AppError = result.error
      // No reply, or a passing fault: it may or may not have happened, so the same attempt can be named again.
      if (unsure(error)) apply({ type: 'undoFailed', error })
      else await load({ kind: 'info', message: `${error.message} Nothing was undone.` })
      return false
    },
    [apply, load],
  )

  const undo = useCallback((): Promise<boolean> => {
    const done = Promise.resolve(true)
    const now = latest.current
    // A grade that has not been sent yet is the last one given, so undo just takes it off.
    if (now.status === 'ready' && now.queued) {
      apply({ type: 'unqueue' })
      return done
    }
    if (now.status === 'ready' && now.pending?.status === 'saving') {
      undoAfterSave.current = true
      return done
    }
    const attemptId = now.status === 'ready' ? (now.miss?.attemptId ?? now.view.lastAttemptId) : null
    if (now.status !== 'ready' || !canUndo(now) || attemptId === null) return done
    apply({ type: 'undo' })
    work.current = sendUndo(now.view.sessionId, attemptId)
    return work.current
  }, [apply, sendUndo])

  const retryUndo = () => {
    const now = latest.current
    if (now.status !== 'ready' || now.undo?.status !== 'failed') return
    apply({ type: 'retryUndo' })
    work.current = sendUndo(now.view.sessionId, now.undo.attemptId)
  }

  const elapsed = () => Math.min(3_600_000, Math.max(0, Math.round(performance.now() - shownAt.current)))

  /** Puts the grade on the card now showing, and returns what to send. */
  const give = useCallback(
    (grade: Grade, durationMs: number): GradeInput | null => {
      const now = latest.current
      if (now.status !== 'ready' || now.pending || !now.card || !canGrade(now, grade)) return null
      const input: GradeInput = {
        sessionId: now.view.sessionId,
        attemptId: crypto.randomUUID(),
        cardId: now.card.id,
        version: now.card.version,
        grade,
        durationMs,
        answerText: now.typed?.text.slice(0, 600) ?? null,
      }
      apply({ type: 'grade', input })
      return input
    },
    [apply],
  )

  const send = useCallback(
    async (first: GradeInput): Promise<boolean> => {
      let saved = true
      // A grade given while this one was on its way is sent next, one at a time.
      for (let next: GradeInput | null = first; next; ) {
        const input: GradeInput = next
        next = null
        const result = await call(() => studyApi.gradeCard({ data: input }))
        const wantsUndo = undoAfterSave.current
        undoAfterSave.current = false
        const waiting = latest.current.status === 'ready' ? latest.current.queued : null
        if (result.ok) {
          apply({ type: 'gradeSaved', attemptId: input.attemptId, view: result.data })
          // Still there only if the same card, at the same version, is still on screen.
          const held = latest.current.status === 'ready' ? latest.current.queued : null
          if (wantsUndo) return undo()
          if (held) next = give(held.grade, held.durationMs)
          // The waiting grade was not applied, and the line that says so has to be seen.
          else if (waiting) saved = false
          continue
        }
        const error: AppError = result.error
        // These cannot succeed by sending the same grade again: read the session afresh.
        if (error.code === 'stale_card' || error.code === 'not_found' || error.code === 'session_closed') {
          const also = waiting ? ` ${GRADE_WORDS[waiting.grade]} for the next card was not applied.` : ''
          await load({ kind: 'info', message: `${error.message} The grade was not saved.${also}` })
          return false
        }
        saved = false
        apply({ type: 'gradeFailed', attemptId: input.attemptId, error })
      }
      return saved
    },
    [apply, give, load, undo],
  )

  const retry = () => {
    const now = latest.current
    if (now.status !== 'ready' || now.pending?.status !== 'failed') return
    const input = now.pending.input
    apply({ type: 'retry' })
    work.current = send(input)
  }

  /** Sends what the drawer asked for. The state holds it, so that trying again sends the same. */
  const sendStep = async (step: Step): Promise<boolean> => {
    const now = latest.current
    if (now.status !== 'ready' || !now.miss) return true
    const { sessionId } = now.view
    const { attemptId } = now.miss
    let failure: AppError
    if (step.kind === 'cause') {
      const result = await call(() => studyApi.chooseCause({ data: { sessionId, attemptId, cause: step.cause, replacementId: step.replacementId } }))
      if (result.ok) {
        apply({ type: 'causeSaved', attemptId: result.data.attemptId, view: result.data.session, help: result.data.help })
        return true
      }
      failure = result.error
    } else if (step.kind === 'finish') {
      const result = await call(() => studyApi.finishRemediation({ data: { attemptId, retryText: step.retryText } }))
      if (result.ok) {
        apply({ type: 'finished' })
        return true
      }
      failure = result.error
    } else if (step.kind === 'suspend') {
      const result = await call(() => memoryApi.setSuspended({ data: { cardId: step.cardId, suspended: true } }))
      if (result.ok) {
        const reloaded = await call(() => startScope(scope))
        if (reloaded.ok) apply({ type: 'suspended', view: reloaded.data })
        else await load({ kind: 'info', message: 'Card suspended. You can bring it back in Leeches.' })
        return true
      }
      failure = result.error
    } else {
      const result = await call(() => studyApi.undoGrade({ data: { sessionId, attemptId } }))
      if (result.ok) {
        apply({ type: 'overridden', view: result.data })
        return true
      }
      failure = result.error
    }
    if (unsure(failure)) apply({ type: 'stepFailed', error: failure })
    else await load({ kind: 'info', message: `${failure.message} The last step was not saved.` })
    return false
  }

  /** Puts a step on the drawer and sends it, unless the state refused it. */
  const step = (action: Action) => {
    const before = latest.current
    apply(action)
    const now = latest.current
    if (now !== before && now.status === 'ready' && now.miss?.saving) work.current = sendStep(now.miss.saving)
  }

  const grade = (chosen: Grade) => {
    const now = latest.current
    if (now.status !== 'ready' || !canGrade(now, chosen)) return
    if (now.pending?.status === 'failed') return retry()
    if (now.pending) {
      // An undo asked for during this save is about to replace the card.
      if (!undoAfterSave.current) apply({ type: 'queue', grade: chosen, durationMs: elapsed() })
      return
    }
    const input = give(chosen, elapsed())
    if (input) work.current = send(input)
  }

  /** Shows the answer beside what was written or picked. A wrong one saves Again at once (D15). */
  const answered = (cardId: string, check: AnswerCheck | null) => {
    apply({ type: 'checked', cardId, check })
    const now = latest.current
    if (now.status === 'ready' && now.card?.id === cardId && gradesItself(now)) grade(1)
  }

  const submit = async (text: string, how?: 'chosen') => {
    const now = latest.current
    if (now.status !== 'ready' || !now.card || now.revealed || now.typed?.checking || text.trim() === '') return
    const { id: cardId, mode, answer } = now.card
    // A rewrite has many right answers: nothing is checked, and the learner grades.
    if (mode === 'upgrade') {
      apply({ type: 'submit', text, how: 'written' })
      apply({ type: 'checked', cardId, check: null })
      return
    }
    apply(how ? { type: 'submit', text, how } : { type: 'submit', text })
    const result = await call(() => studyApi.checkAnswer({ data: { cardId, text } }))
    if (how !== 'chosen') return answered(cardId, result.ok ? result.data : null)
    // Which choice is right is known here. The check only says what differs.
    const right = text === answer.display || answer.accept.includes(text)
    const found = result.ok ? result.data : null
    answered(cardId, { verdict: right ? 'match' : 'mismatch', matched: right ? text : null, reason: found?.reason ?? null, comparison: right ? null : (found?.comparison ?? null) })
  }

  /** The corrected answer in the drawer. Only one that fits is recorded, so that it can be tried again. */
  const correct = async (text: string) => {
    const now = latest.current
    if (now.status !== 'ready' || !now.card || !now.miss || now.miss.saving || now.miss.retry?.status === 'checking' || text.trim() === '') return
    const { id: cardId, mode, answer, prompt } = now.card
    // There is nothing to check a recall card against.
    if (mode === 'flip') return step({ type: 'finish', retryText: text })
    if (prompt.options) {
      if (text === answer.display || answer.accept.includes(text)) return step({ type: 'finish', retryText: text })
      apply({ type: 'retryChecking' })
      return apply({ type: 'retryChecked', reason: null })
    }
    apply({ type: 'retryChecking' })
    const result = await call(() => studyApi.checkAnswer({ data: { cardId, text } }))
    const after = latest.current
    // Skipped, undone or closed while it was being checked.
    if (after.status !== 'ready' || after.miss?.retry?.status !== 'checking' || after.card?.id !== cardId) return
    if (!result.ok) return apply({ type: 'retryUnchecked', message: `${result.error.message} Your answer is still here.` })
    if (result.data.verdict === 'match') return step({ type: 'finish', retryText: text })
    apply({ type: 'retryChecked', reason: result.data.reason })
  }

  /** Puts another card in the place of a listening card that nothing here can play. */
  const [teachBusy, setTeachBusy] = useState(false)

  const introduce = useCallback(
    async (testNow: boolean): Promise<boolean> => {
      const now = latest.current
      const teach = now.status === 'ready' ? now.view.teach : null
      if (now.status !== 'ready' || !teach || teachBusy) return false
      setTeachBusy(true)
      const result = await call(() =>
        studyApi.markIntroduced({ data: { sessionId: now.view.sessionId, cardId: teach.cardId, testNow } }),
      )
      setTeachBusy(false)
      if (result.ok) {
        apply({ type: 'loaded', view: result.data })
        return true
      }
      apply({ type: 'loaded', view: now.view, notice: { kind: 'info', message: result.error.message } })
      return false
    },
    [apply, teachBusy],
  )

  const buryTeach = useCallback(async (): Promise<boolean> => {
    const now = latest.current
    const teach = now.status === 'ready' ? now.view.teach : null
    if (now.status !== 'ready' || !teach || teachBusy) return false
    setTeachBusy(true)
    const buried = await call(() => studyApi.buryCard({ data: { cardId: teach.cardId, days: 1, siblings: true } }))
    if (!buried.ok) {
      setTeachBusy(false)
      apply({ type: 'loaded', view: now.view, notice: { kind: 'info', message: buried.error.message } })
      return false
    }
    const refreshed = await call(() => studyApi.getSession({ data: { sessionId: now.view.sessionId } }))
    setTeachBusy(false)
    if (refreshed.ok) {
      apply({ type: 'loaded', view: refreshed.data, notice: { kind: 'info', message: 'Buried until tomorrow.' } })
      return true
    }
    await load({ kind: 'info', message: 'Buried until tomorrow.' })
    return true
  }, [apply, load, teachBusy])

  const [burying, setBurying] = useState(false)

  /** Quick-buries the active card and its siblings until tomorrow's 04:00 study day without mutating FSRS state (R8.2.4, R8.3.4). */
  const buryCurrent = useCallback(async (): Promise<boolean> => {
    const now = latest.current
    if (now.status !== 'ready' || !now.card || now.view.practiceMode === 'cram' || now.pending || now.undo || burying) return false
    setBurying(true)
    const buried = await call(() => studyApi.buryCard({ data: { cardId: now.card?.id ?? '', days: 1, siblings: true } }))
    if (!buried.ok) {
      setBurying(false)
      apply({ type: 'loaded', view: now.view, notice: { kind: 'info', message: buried.error.message } })
      return false
    }
    const refreshed = await call(() => studyApi.getSession({ data: { sessionId: now.view.sessionId } }))
    setBurying(false)
    if (refreshed.ok) {
      apply({ type: 'loaded', view: refreshed.data, notice: { kind: 'info', message: 'Buried until tomorrow.' } })
      return true
    }
    await load({ kind: 'info', message: 'Buried until tomorrow.' })
    return true
  }, [apply, burying, load])

  const swap = async (cardId: string): Promise<string | null> => {
    const now = latest.current
    if (now.status !== 'ready' || now.card?.id !== cardId || now.revealed || now.pending || now.undo) return null
    const result = await call(() => studyApi.swapCard({ data: { sessionId: now.view.sessionId, cardId } }))
    if (!result.ok) return result.error.message
    const after = latest.current
    if (after.status !== 'ready' || after.card?.id !== cardId) return null
    if (result.data.current?.id === cardId) return 'This card could not be set aside.'
    apply({ type: 'loaded', view: result.data, notice: { kind: 'info', message: 'That card needs sound, and nothing here can play it. It waits for another day.' } })
    return null
  }

  // Leaving waits for whatever is on its way, and stays if that did not work (REQ-002).
  // Once a save is known to have failed, leaving again asks: the user decides, and is never held.
  const [leaving, setLeaving] = useState<{ failed: Failed; answer: (leave: boolean) => void } | null>(null)
  const asking = useRef(false)
  /** Set when leaving has waited long enough for the user to wonder. */
  const [slowLeave, setSlowLeave] = useState(false)
  const shouldBlockFn = useCallback(async ({ current, next }: { current: { pathname: string }; next: { pathname: string } }) => {
    if (current.pathname === next.pathname) return false
    const rule = leaveRule(latest.current)
    if (rule === 'go') return false
    const failed = failedSave(latest.current)
    if (rule === 'ask' && failed) {
      // A second way out tried while the question is open changes nothing.
      if (asking.current) return true
      asking.current = true
      return new Promise<boolean>((block) => {
        const answer = (leave: boolean) => {
          asking.current = false
          setLeaving(null)
          block(!leave)
        }
        setLeaving({ failed, answer })
      })
    }
    const timer = setTimeout(() => setSlowLeave(true), 600)
    try {
      let waited: Promise<boolean>
      do {
        waited = work.current
        if (!(await waited)) return true
      } while (waited !== work.current)
      return unsaved(latest.current)
    } finally {
      clearTimeout(timer)
      setSlowLeave(false)
    }
  }, [])
  // Closing or reloading the tab cannot wait, so the browser asks, and only then.
  const enableBeforeUnload = useCallback(() => unsaved(latest.current), [])
  useBlocker({ shouldBlockFn, enableBeforeUnload })

  return {
    state,
    leaving,
    slowLeave,
    teachBusy,
    introduce,
    buryTeach,
    burying,
    buryCurrent,
    reload: () => {
      dispatch({ type: 'load' })
      void load()
    },
    reveal: () => apply({ type: 'reveal' }),
    submit,
    choose: (option: string) => void submit(option, 'chosen'),
    grade,
    retry,
    undo,
    retryUndo,
    swap,
    chooseCause: (cause: Cause) => step({ type: 'chooseCause', cause, replacementId: crypto.randomUUID() }),
    correct,
    /** Ends the step where it stands: the corrected answer, or the new sentence after it. */
    skip: () => (latest.current.status === 'ready' && latest.current.miss?.extra ? apply({ type: 'next' }) : step({ type: 'finish', retryText: null })),
    /** Keeps the panel for the way back from the rule. */
    readRule: (draft: string) => {
      const now = latest.current
      if (canPark(now) && now.miss) parked = { ...now, miss: { ...now.miss, draft } }
    },
    override: () => step({ type: 'override' }),
    suspend: () => step({ type: 'suspend' }),
    retryStep: () => step({ type: 'retryStep' }),
    askClose: () => apply({ type: 'askClose' }),
    stay: () => apply({ type: 'stay' }),
    /** Closes a drawer whose save failed, after the user has said so. The session is read afresh. */
    abandon: () => void load({ kind: 'info', message: 'Closed without knowing that it was saved.' }),
    edited: (card: StudyCard) => apply({ type: 'edited', card }),
  }
}
