import { useBlocker } from '@tanstack/react-router'
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import type { AppError } from '~/lib/shared/result'
import type { Grade } from '~/lib/shared/scheduling'
import type { GradeInput, StudyCard } from '~/lib/shared/study'
import { call } from '../call'
import { studyApi } from '../study-client'
import { canGrade, canUndo, GRADE_WORDS, initialState, failedSave, leaveRule, reduce, unsaved, type Action, type Failed, type Notice, type ReviewState } from './machine'

export function useReview() {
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

  const load = useCallback(async (notice?: Notice) => {
    const result = await call(() => studyApi.startSession())
    if (result.ok) dispatch(notice ? { type: 'loaded', view: result.data, notice } : { type: 'loaded', view: result.data })
    else dispatch({ type: 'loadFailed', error: result.error })
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // Updates `latest` at once as well, so that a second key press before the next render sees it.
  const apply = useCallback((action: Action) => {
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
      if (error.code === 'unavailable' || error.code === 'internal') apply({ type: 'undoFailed', error })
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
    if (now.status !== 'ready' || !canUndo(now) || now.view.lastAttemptId === null) return done
    apply({ type: 'undo' })
    work.current = sendUndo(now.view.sessionId, now.view.lastAttemptId)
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
    reload: () => {
      dispatch({ type: 'load' })
      void load()
    },
    reveal: () => dispatch({ type: 'reveal' }),
    submit: async (text: string) => {
      const now = latest.current
      if (now.status !== 'ready' || !now.card || now.revealed || now.typed?.checking || text.trim() === '') return
      const cardId = now.card.id
      dispatch({ type: 'submit', text })
      const result = await call(() => studyApi.checkAnswer({ data: { cardId, text } }))
      dispatch({ type: 'checked', cardId, check: result.ok ? result.data : null })
    },
    grade: (grade: Grade) => {
      const now = latest.current
      if (now.status !== 'ready' || !canGrade(now, grade)) return
      if (now.pending?.status === 'failed') return retry()
      if (now.pending) {
        // An undo asked for during this save is about to replace the card.
        if (!undoAfterSave.current) apply({ type: 'queue', grade, durationMs: elapsed() })
        return
      }
      const input = give(grade, elapsed())
      if (input) work.current = send(input)
    },
    retry,
    undo,
    retryUndo,
    edited: (card: StudyCard) => dispatch({ type: 'edited', card }),
  }
}
