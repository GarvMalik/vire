import { describe, expect, it } from 'vitest'
import { canGrade, canUndo, initialState, failedSave, leaveRule, reduce, suggestedGrade, unsaved, type Action, type Ready, type ReviewState } from '~/components/review/machine'
import type { GradeInput, SessionView, StudyCard } from '~/lib/shared/study'
import { LEARN_AHEAD_MS } from '~/lib/shared/scheduling'

const card = (id: string, mode: StudyCard['mode'] = 'flip', version = 0): StudyCard => ({
  id, noteId: id, version, mode, track: 'fi', collection: 'c', collectionAfterReveal: null, stage: 'acquisition',
  prompt: { lang: 'fi', instruction: 'i', text: id, cue: null, gloss: null },
  promptPronunciation: null,
  answer: { lang: 'en', display: `${id}!`, accept: [], reject: [], lemma: null, features: null, form: null, note: null, examples: [] },
  answerPronunciation: { standard: null, spoken: null },
  picture: null, region: null,
  intervals: { 1: 1, 2: 2, 3: 3, 4: 4 },
})
const view = (current: StudyCard | null, upcoming: StudyCard | null, extra: Partial<SessionView> = {}): SessionView => ({
  sessionId: 's', studyDay: '2026-12-23', practiceMode: 'scheduled', scopedCollection: null, sectionIndex: null, contrast: null, teach: null, current, upcoming, done: 0, remaining: 3, returning: 0, lastAttemptId: null, nextDueAt: null, ...extra,
})
const input = (cardId: string, grade: GradeInput['grade'] = 3, attemptId = 'a1'): GradeInput => ({
  sessionId: 's', attemptId, cardId, version: 0, grade, durationMs: 1, answerText: null,
})
const run = (...actions: Action[]) => actions.reduce<ReviewState>(reduce, initialState) as Ready
const start: Action = { type: 'loaded', view: view(card('a'), card('b')) }

describe('REQ-006 reveal', () => {
  it('starts hidden and only reveals on request', () => {
    expect(run(start).revealed).toBe(false)
    expect(canGrade(run(start), 3)).toBe(false)
    expect(run(start, { type: 'reveal' }).revealed).toBe(true)
  })

  it('keeps a typed card hidden until the check comes back, and ignores a check for another card', () => {
    const typing = run({ type: 'loaded', view: view(card('a', 'typed'), null) }, { type: 'submit', text: 'x' })
    expect(typing.revealed).toBe(false)
    expect((reduce(typing, { type: 'checked', cardId: 'zzz', check: null }) as Ready).revealed).toBe(false)
    const checked = reduce(typing, { type: 'checked', cardId: 'a', check: { verdict: 'mismatch', matched: null, reason: null, comparison: null } })
    expect((checked as Ready).revealed).toBe(true)
    expect(suggestedGrade(checked)).toBe(1)
  })

  it('does not submit an empty answer', () => {
    expect(run(start, { type: 'submit', text: '  ' }).typed).toBeNull()
  })
})

describe('REQ-001 a grade is never lost', () => {
  const graded: Action[] = [start, { type: 'reveal' }, { type: 'grade', input: input('a') }]

  it('shows the upcoming card at once and keeps the graded one', () => {
    const s = run(...graded)
    expect(s.card?.id).toBe('b')
    expect(s.revealed).toBe(false)
    expect(s.pending?.card.id).toBe('a')
    expect(s.view.done).toBe(1)
    expect(canUndo(s)).toBe(false)
  })

  it('counts as unsaved from the key press until the server has it, and while a save has failed', () => {
    expect(unsaved(run(start, { type: 'reveal' }))).toBe(false)
    expect(unsaved(run(...graded))).toBe(true)
    expect(unsaved(run(...graded, { type: 'gradeSaved', attemptId: 'a1', view: view(card('b'), null) }))).toBe(false)
    expect(unsaved(run(...graded, { type: 'gradeFailed', attemptId: 'a1', error: { code: 'unavailable', message: 'm' } }))).toBe(true)
  })

  it('waits for a save on its way, and asks before leaving once it has failed (REQ-002)', () => {
    const failed: Action = { type: 'gradeFailed', attemptId: 'a1', error: { code: 'unavailable', message: 'm' } }
    expect(leaveRule(run(start))).toBe('go')
    expect(leaveRule(run(...graded))).toBe('wait')
    expect(leaveRule(run(...graded, failed))).toBe('ask')
    expect(leaveRule(run(...graded, failed, { type: 'retry' }))).toBe('wait')
    expect(failedSave(run(...graded, failed))).toEqual({ kind: 'grade', grade: 3, word: 'a', lang: 'fi' })
  })

  it('names a typed card by its answer, and an undo as an undo', () => {
    const typed: Action = { type: 'loaded', view: view(card('a', 'typed'), card('b')) }
    const failed: Action = { type: 'gradeFailed', attemptId: 'a1', error: { code: 'unavailable', message: 'm' } }
    expect(failedSave(run(typed, { type: 'reveal' }, { type: 'grade', input: input('a') }, failed))).toMatchObject({ word: 'a!', lang: 'en' })
    const undoing: Action[] = [{ type: 'loaded', view: view(card('a'), null, { lastAttemptId: 'a0' }) }, { type: 'undo' }]
    expect(leaveRule(run(...undoing))).toBe('wait')
    const lost: Action = { type: 'undoFailed', error: { code: 'unavailable', message: 'm' } }
    expect(failedSave(run(...undoing, lost))).toEqual({ kind: 'undo' })
    expect(leaveRule(run(...undoing, lost))).toBe('ask')
  })

  it('does not send a second grade while the first is unconfirmed', () => {
    const s = run(...graded, { type: 'reveal' })
    expect(reduce(s, { type: 'grade', input: input('b', 3, 'a2') })).toBe(s)
  })

  const waiting: Action[] = [...graded, { type: 'reveal' }, { type: 'queue', grade: 4, durationMs: 700 }]

  it('holds one grade for the card on screen, with the time of the key press', () => {
    expect(run(...waiting).queued).toEqual({ grade: 4, cardId: 'b', version: 0, durationMs: 700 })
    expect(run(...waiting, { type: 'queue', grade: 2, durationMs: 900 }).queued?.grade).toBe(2)
    expect(run(...graded, { type: 'queue', grade: 4, durationMs: 1 }).queued).toBeNull() // not revealed yet
    expect(run(...waiting, { type: 'unqueue' }).queued).toBeNull()
  })

  it('keeps the waiting grade when the save is confirmed and the same card stays, ready to send', () => {
    const s = run(...waiting, { type: 'gradeSaved', attemptId: 'a1', view: view(card('b'), card('c')) })
    expect(s.pending).toBeNull()
    expect(s.queued?.cardId).toBe(s.card?.id)
    expect(canGrade(s, 4)).toBe(true)
    const sent = reduce(s, { type: 'grade', input: input('b', 4, 'a2') }) as Ready
    expect(sent.queued).toBeNull()
    expect(sent.pending?.input.cardId).toBe('b')
  })

  it('drops the waiting grade when the save fails, and leaves that card to be graded', () => {
    const failed = run(...waiting, { type: 'gradeFailed', attemptId: 'a1', error: { code: 'internal', message: 'no' } })
    expect(failed.queued).toBeNull()
    expect(failed.card?.id).toBe('a')
    const again = reduce(failed, { type: 'retry' }) as Ready
    expect(again.card?.id).toBe('b')
    expect(again.queued).toBeNull()
    expect(again.revealed).toBe(false)
  })

  it('drops the waiting grade when the server puts up another card or another version', () => {
    for (const next of [card('c'), card('b', 'flip', 1)]) {
      const s = run(...waiting, { type: 'gradeSaved', attemptId: 'a1', view: view(next, null) })
      expect(s.queued).toBeNull()
      expect(s.revealed).toBe(false)
      expect(s.notice).toEqual({ kind: 'info', message: 'The card changed, so Easy was not applied to it.' })
    }
  })

  it('counts a card as gone only if it will not come back in this session', () => {
    const long = card('a')
    long.intervals = { 1: 60_000, 2: LEARN_AHEAD_MS, 3: LEARN_AHEAD_MS + 1, 4: 86_400_000 }
    const after = (grade: GradeInput['grade']) =>
      run({ type: 'loaded', view: view(long, card('b')) }, { type: 'reveal' }, { type: 'grade', input: input('a', grade) }).view.remaining
    expect([after(1), after(2), after(3), after(4)]).toEqual([3, 3, 2, 2])
  })

  it('keeps what the user is doing when the server agrees', () => {
    const s = run(...graded, { type: 'reveal' }, { type: 'gradeSaved', attemptId: 'a1', view: view(card('b'), card('c'), { done: 1, lastAttemptId: 'a1' }) })
    expect(s.revealed).toBe(true)
    expect(s.pending).toBeNull()
    expect(s.view.upcoming?.id).toBe('c')
  })

  it('takes the server card when it differs', () => {
    const s = run(...graded, { type: 'reveal' }, { type: 'gradeSaved', attemptId: 'a1', view: view(card('c'), null) })
    expect(s.card?.id).toBe('c')
    expect(s.revealed).toBe(false)
  })

  it('ignores an answer for another attempt', () => {
    const s = run(...graded)
    expect(reduce(s, { type: 'gradeSaved', attemptId: 'old', view: view(null, null) })).toBe(s)
  })

  it('puts a failed grade back on screen and retries it with the same attemptId', () => {
    const failed = run(...graded, { type: 'gradeFailed', attemptId: 'a1', error: { code: 'internal', message: 'no' } })
    expect(failed.card?.id).toBe('a')
    expect(failed.revealed).toBe(true)
    expect(failed.pending?.status).toBe('failed')
    expect(failed.view.done).toBe(0)
    expect(canGrade(failed, 1)).toBe(false)
    expect(canGrade(failed, 3)).toBe(true)
    const again = reduce(failed, { type: 'retry' }) as Ready
    expect(again.pending?.status).toBe('saving')
    expect(again.pending?.input.attemptId).toBe('a1')
    expect(again.card?.id).toBe('b')
  })
})

describe('REQ-002 undo', () => {
  it('shows the card again, unrevealed', () => {
    const s = run({ type: 'loaded', view: view(card('b'), null, { lastAttemptId: 'a1' }) }, { type: 'reveal' }, { type: 'undo' })
    expect(s.undo).toEqual({ attemptId: 'a1', status: 'sending' })
    const undone = reduce(s, { type: 'undone', view: view(card('a', 'flip', 2), null) }) as Ready
    expect(undone.card?.id).toBe('a')
    expect(undone.revealed).toBe(false)
    expect(undone.undo).toBeNull()
  })

  it('keeps an unanswered undo, blocks grading, and retries the same attempt', () => {
    const failed = run(
      { type: 'loaded', view: view(card('b'), null, { lastAttemptId: 'a1' }) },
      { type: 'reveal' },
      { type: 'undo' },
      { type: 'undoFailed', error: { code: 'unavailable', message: 'no' } },
    )
    expect(failed.undo).toEqual({ attemptId: 'a1', status: 'failed' })
    expect(canGrade(failed, 3)).toBe(false)
    expect(canUndo(failed)).toBe(false)
    expect((reduce(failed, { type: 'retryUndo' }) as Ready).undo).toEqual({ attemptId: 'a1', status: 'sending' })
  })

  it('does nothing when there is nothing to undo', () => {
    expect(run(start, { type: 'undo' }).undo).toBeNull()
  })
})
