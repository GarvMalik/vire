import { describe, expect, it } from 'vitest'
import { buildCue, buildExample, buildSplit, fieldsOf, simplerFrom } from '~/components/leeches/forms'
import { commandFor } from '~/components/keys/keymap'
import { causeWords, differs } from '~/components/remediation/words'
import { shuffled } from '~/components/review/choices'
import { readEdit } from '~/components/review/edit'
import { longInterval } from '~/components/review/format'
import { canGrade, canOverride, canPark, canResume, canUndo, failedSave, gradesItself, initialState, leaveRule, reduce, suggestedGrade, unsaved, type Action, type Ready, type ReviewState } from '~/components/review/machine'
import type { NoteCard } from '~/lib/shared/content'
import type { RuleHelp } from '~/lib/shared/remediation'
import type { GradeInput, SessionView, StudyCard } from '~/lib/shared/study'

const card = (id: string, mode: StudyCard['mode'] = 'typed', options?: string[]): StudyCard => ({
  id, noteId: id, version: 0, mode, track: 'fi', collection: 'c', collectionAfterReveal: null, stage: 'acquisition',
  prompt: { lang: 'fi', instruction: 'i', text: id, cue: null, gloss: null, ...(options ? { options } : {}) },
  promptPronunciation: null,
  answer: { lang: 'fi', display: options?.[0] ?? `${id}!`, accept: [], reject: [], lemma: null, features: null, form: null, note: null, examples: [] },
  answerPronunciation: { standard: null, spoken: null },
  picture: null, region: null,
  intervals: { 1: 1, 2: 2, 3: 3, 4: 4 },
})
const view = (current: StudyCard | null, upcoming: StudyCard | null = null, extra: Partial<SessionView> = {}): SessionView => ({
  sessionId: 's', studyDay: '2026-12-23', practiceMode: 'scheduled', scopedCollection: null, sectionIndex: null, contrast: null, teach: null, current, upcoming, done: 0, remaining: 2, returning: 0, lastAttemptId: null, nextDueAt: null, ...extra,
})
const input = (grade: GradeInput['grade'] = 1, attemptId = 'a1'): GradeInput => ({ sessionId: 's', attemptId, cardId: 'a', version: 0, grade, durationMs: 1, answerText: 'x' })
const run = (...actions: Action[]) => actions.reduce<ReviewState>(reduce, initialState) as Ready

const error = { code: 'unavailable' as const, message: 'No reply.' }
const wrong = { verdict: 'mismatch' as const, matched: null, reason: null, comparison: null }
const after = view(card('b'), null, { done: 1, lastAttemptId: 'a1' })
const missed: Action[] = [
  { type: 'loaded', view: view(card('a'), card('b')) },
  { type: 'submit', text: 'x' },
  { type: 'checked', cardId: 'a', check: wrong },
  { type: 'grade', input: input() },
]
const open: Action[] = [...missed, { type: 'gradeSaved', attemptId: 'a1', view: after }]
const slip: Action = { type: 'chooseCause', cause: 'slip', replacementId: 'r1' }
const hard: Action = { type: 'causeSaved', attemptId: 'r1', view: { ...after, lastAttemptId: 'r1' }, help: null }
const restored = view(card('a'), card('b'))

describe('REQ-007 Again opens the drawer', () => {
  it('REQ-007 a wrong typed answer grades itself, and only a wrong one', () => {
    const checked = run(...missed.slice(0, 3))
    expect(gradesItself(checked)).toBe(true)
    expect(gradesItself(run(missed[0] as Action, { type: 'reveal' }))).toBe(false)
  })

  it('REQ-036 in a drill a wrong answer stays on screen, Again is only suggested, and no panel opens', () => {
    const cram = { practiceMode: 'cram' as const }
    const checked = run({ type: 'loaded', view: view(card('a'), card('b'), cram) }, ...missed.slice(1, 3))
    expect(gradesItself(checked)).toBe(false)
    expect(suggestedGrade(checked)).toBe(1)
    const sent = reduce(checked, { type: 'grade', input: input() }) as Ready
    expect(sent.pending?.drawer).toBe(false)
    const saved = reduce(sent, { type: 'gradeSaved', attemptId: 'a1', view: { ...after, ...cram } }) as Ready
    expect(saved.miss).toBeNull()
    expect(saved.card?.id).toBe('b')
  })

  it('REQ-007 keeps the card until Again is saved, takes no second grade, then opens', () => {
    const saving = run(...missed)
    expect(saving.card?.id).toBe('a')
    expect(saving.miss).toBeNull()
    expect(canGrade(saving, 1)).toBe(false)
    expect(reduce(saving, { type: 'queue', grade: 1, durationMs: 1 })).toBe(saving)
    const drawer = run(...open)
    expect(drawer.card?.id).toBe('a')
    expect(drawer.miss).toMatchObject({ attemptId: 'a1', cause: null })
    expect(canGrade(drawer, 3)).toBe(false)
    expect(unsaved(drawer)).toBe(false)
  })

  it('REQ-007 a failed Again stays on the card and opens once it is sent again', () => {
    const failed = run(...missed, { type: 'gradeFailed', attemptId: 'a1', error })
    expect(failed.miss).toBeNull()
    expect(failedSave(failed)?.kind).toBe('grade')
    const again = run(...missed, { type: 'gradeFailed', attemptId: 'a1', error }, { type: 'retry' }, { type: 'gradeSaved', attemptId: 'a1', view: after })
    expect(again.miss?.attemptId).toBe('a1')
  })

  it('REQ-007 Good, Hard and Easy move on as before', () => {
    const s = run(missed[0] as Action, { type: 'reveal' }, { type: 'grade', input: input(3) })
    expect(s.card?.id).toBe('b')
    expect(s.miss).toBeNull()
  })

  it('REQ-010 the card in the panel has the version its grade gave it, so that an edit from there is taken', () => {
    expect(run(...open).card?.version).toBe(1)
    expect(run(...open, { type: 'chooseCause', cause: 'gap', replacementId: 'r1' }, { type: 'causeSaved', attemptId: 'a1', view: after, help: null }).card?.version).toBe(1)
    // A slip takes the Again back and saves a Hard.
    expect(run(...open, slip, hard).card?.version).toBe(3)
  })

  it('REQ-007 a slip turns Again into Hard, is chosen once, and says the new interval', () => {
    const s = run(...open, slip, hard)
    expect(s.miss).toMatchObject({ attemptId: 'r1', cause: 'slip', changed: true, saving: null })
    expect(reduce(s, { type: 'chooseCause', cause: 'gap', replacementId: 'r2' })).toBe(s)
    expect(causeWords('slip', true, card('a'), longInterval)).toBe('Counted as Hard instead. Next in 1 minute.')
    const done = run(...open, slip, hard, { type: 'finish', retryText: 'a!' }, { type: 'finished' })
    expect(done.card?.id).toBe('b')
    expect(done.miss).toBeNull()
    expect(done.notice).toMatchObject({ kind: 'graded', grade: 2 })
  })

  it('REQ-007 where the grade does not change, nothing says it did', () => {
    const s = run(...open, slip, { type: 'causeSaved', attemptId: 'a1', view: after, help: null })
    expect(s.miss?.changed).toBe(false)
    expect(causeWords('slip', false, card('a'), longInterval)).not.toMatch(/Hard/)
    expect(causeWords('gap', false, card('a'), longInterval)).toBe('Noted.')
  })

  it('REQ-007 a wrong retry stays open, and a skip moves on', () => {
    const s = run(...open, { type: 'retryChecking' }, { type: 'retryChecked', reason: 'r' })
    expect(s.miss?.retry).toEqual({ status: 'mismatch', reason: 'r' })
    expect(run(...open, { type: 'finish', retryText: null }, { type: 'finished' }).card?.id).toBe('b')
    const unchecked = run(...open, { type: 'retryChecking' }, { type: 'retryUnchecked', message: 'm' })
    expect(unchecked.miss).toMatchObject({ retry: null, error: 'm' })
  })

  it('REQ-007 "My answer was right" returns the revealed card, and Again then opens no drawer', () => {
    const s = run(...open, { type: 'override' }, { type: 'overridden', view: restored })
    expect(s).toMatchObject({ revealed: true, overridden: true, miss: null })
    expect(s.typed?.text).toBe('x')
    expect(suggestedGrade(s)).toBeNull()
    expect(gradesItself(s)).toBe(false)
    expect(canGrade(s, 3)).toBe(true)
    const again = reduce(s, { type: 'grade', input: input(1, 'a2') }) as Ready
    expect(again.pending?.drawer).toBe(false)
    expect(again.card?.id).toBe('b')
  })

  it('REQ-007 "My answer was right" is not offered without a mismatch', () => {
    const pressed = run(missed[0] as Action, { type: 'reveal' }, { type: 'grade', input: input() }, { type: 'gradeSaved', attemptId: 'a1', view: after })
    expect(pressed.miss).not.toBeNull()
    expect(canOverride(pressed)).toBe(false)
    expect(canOverride(run(...open))).toBe(true)
  })

  it('REQ-6207 supports 1-click suspend from the remediation drawer and preserves next card on in-drawer edit', () => {
    const edited = run(...open, { type: 'edited', card: { ...card('a'), version: 2 } })
    expect(edited.card?.version).toBe(2)
    // Editing while the drawer is open must not overwrite the upcoming card held in view.current.
    expect(edited.view.current?.id).toBe('b')

    const suspending = run(...open, { type: 'suspend' })
    expect(suspending.miss?.saving).toEqual({ kind: 'suspend', cardId: 'a' })
    expect(unsaved(suspending)).toBe(true)

    const failed = reduce(suspending, { type: 'stepFailed', error }) as Ready
    expect(failed.miss?.failed).toEqual({ kind: 'suspend', cardId: 'a' })

    const done = run(...open, { type: 'suspend' }, { type: 'suspended', view: after })
    expect(done.miss).toBeNull()
    expect(done.card?.id).toBe('b')
    expect(done.notice).toEqual({ kind: 'info', message: 'Card suspended. You can bring it back in Leeches.' })
  })
})

describe('REQ-002 undo and leaving with the drawer open', () => {
  it('REQ-002 undo takes back the newest grade of the miss, Again or the Hard', () => {
    expect(run(...open, { type: 'undo' }).undo?.attemptId).toBe('a1')
    expect(run(...open, slip, hard, { type: 'undo' }).undo?.attemptId).toBe('r1')
    const undone = run(...open, { type: 'undo' }, { type: 'undone', view: restored })
    expect(undone).toMatchObject({ miss: null, revealed: false })
  })

  it('REQ-002 nothing else is sent while a step or an undo is on its way', () => {
    const saving = run(...open, slip)
    expect(canUndo(saving)).toBe(false)
    expect(unsaved(saving)).toBe(true)
    expect(leaveRule(saving)).toBe('wait')
    expect(reduce(saving, { type: 'finish', retryText: null })).toBe(saving)
    const undoing = run(...open, { type: 'undo' })
    expect(reduce(undoing, slip)).toBe(undoing)
  })

  it('REQ-002 a failed step is kept, sent again whole, and closing asks first', () => {
    const failed = run(...open, slip, { type: 'stepFailed', error })
    expect(failedSave(failed)).toEqual({ kind: 'step' })
    expect(leaveRule(failed)).toBe('ask')
    expect((reduce(failed, { type: 'askClose' }) as Ready).miss?.asking).toBe(true)
    expect(run(...open, slip, { type: 'stepFailed', error }, { type: 'askClose' }, { type: 'stay' }).miss?.asking).toBe(false)
    expect((reduce(failed, { type: 'retryStep' }) as Ready).miss?.saving).toEqual({ kind: 'cause', cause: 'slip', replacementId: 'r1' })
  })

  it('REQ-002 a failed undo in the drawer also asks before closing', () => {
    const failed = run(...open, { type: 'undo' }, { type: 'undoFailed', error })
    expect(leaveRule(failed)).toBe('ask')
    expect((reduce(failed, { type: 'askClose' }) as Ready).miss?.asking).toBe(true)
  })
})

describe('R7.3.4 a new sentence after a gap in the rule', () => {
  const more: RuleHelp['drill'][number] = { cardId: null, exercise: { kind: 'more', slug: 'm', prompt: card('m').prompt, answer: card('m').answer } }
  const help: RuleHelp = { chapterId: 'c', section: 2, heading: 'Rule', next: more, drill: [] }
  const gap = (given: RuleHelp | null): Action[] => [...open, { type: 'chooseCause', cause: 'gap', replacementId: 'r1' }, { type: 'causeSaved', attemptId: 'a1', view: after, help: given }]
  const corrected: Action[] = [{ type: 'finish', retryText: 'a!' }, { type: 'finished' }]

  it('R7.3.4 comes after the corrected answer, sends nothing more, and leads to the next card', () => {
    const s = run(...gap(help), ...corrected)
    expect(s.card?.id).toBe('a')
    expect(s.miss).toMatchObject({ extra: true, saving: null, attemptId: 'a1' })
    expect([unsaved(s), leaveRule(s), canUndo(s), canOverride(s)]).toEqual([false, 'go', true, true])
    // The step is over: it is not sent a second time.
    expect(reduce(s, { type: 'finish', retryText: null })).toBe(s)
    const next = reduce(s, { type: 'next' }) as Ready
    expect(next).toMatchObject({ miss: null, revealed: false, notice: { kind: 'graded', grade: 1 } })
    expect(next.card?.id).toBe('b')
  })

  it('R7.3.4 does not come after a skip, after a slip, or where there is no sentence', () => {
    expect(run(...gap(help), { type: 'finish', retryText: null }, { type: 'finished' }).card?.id).toBe('b')
    expect(run(...open, slip, hard, ...corrected).card?.id).toBe('b')
    expect(run(...gap({ ...help, next: null }), ...corrected).card?.id).toBe('b')
    expect(run(...gap(null), ...corrected).card?.id).toBe('b')
    const early = run(...gap(help))
    expect(reduce(early, { type: 'next' })).toBe(early)
  })

  it('R7.3.4 the panel comes back at the same card after the rule was read, and only if nothing newer was graded', () => {
    const kept = run(...gap(help))
    expect(canPark(kept)).toBe(true)
    expect(canPark(run(...open, slip))).toBe(false)
    expect(canPark(run(missed[0] as Action))).toBe(false)
    expect(canPark(run(...open, { type: 'undo' }))).toBe(false)
    expect(canResume(kept, after)).toBe(true)
    expect(canResume(kept, { ...after, lastAttemptId: 'later' })).toBe(false)
    expect(canResume(kept, { ...after, sessionId: 'other' })).toBe(false)
    const back = reduce({ status: 'loading' }, { type: 'resumed', kept, view: after, card: kept.card! }) as Ready
    expect(back.card?.id).toBe('a')
    expect(back.miss).toEqual(kept.miss)
    expect(back.typed?.text).toBe('x')
  })

  it('R7.3.4 REQ-007 a card that was edited meanwhile comes back as it is now, and what was said about the old answer is gone', () => {
    const kept = run(...gap(help))
    const now = { ...card('a'), version: kept.card!.version + 1, answer: { ...card('a').answer, display: 'uusi', accept: ['uusi'] } }
    const back = reduce({ status: 'loading' }, { type: 'resumed', kept, view: after, card: now }) as Ready
    expect(back.card).toMatchObject({ version: now.version, answer: { display: 'uusi' } })
    expect(back.typed).toMatchObject({ text: 'x', check: { verdict: 'mismatch', reason: null, comparison: null } })
    expect(back.miss).toEqual(kept.miss)
    expect(back.notice).toEqual(kept.notice)
  })
})

describe('REQ-006 choices and drills', () => {
  const options = ['saari', 'sääri', 'sari']

  it('REQ-006 shuffles the same way for an attempt, and not always the right one first', () => {
    expect(shuffled(options, 'k:1')).toEqual(shuffled(options, 'k:1'))
    const firsts = new Set(Array.from({ length: 40 }, (_, done) => shuffled(options, `s:a:${done}`)[0]))
    expect(firsts.size).toBe(3)
  })

  it('REQ-006 keeps the order of the options while the card is on screen', () => {
    const c = card('a', 'listen', options)
    const s = run({ type: 'loaded', view: view(c) }, { type: 'submit', text: 'sari', how: 'chosen' }, { type: 'checked', cardId: 'a', check: wrong })
    expect([...s.options].sort()).toEqual([...options].sort())
    expect(s.options).toEqual(run({ type: 'loaded', view: view(c) }).options)
    expect(gradesItself(s)).toBe(true)
  })

  it('REQ-006 an edit in a drill goes on hiding the chapter', () => {
    const hidden = { ...card('a'), collection: null, collectionAfterReveal: 'Cases' }
    const s = run({ type: 'loaded', view: view(hidden, null, { contrast: { setId: 'x', title: 't' } }) }, { type: 'reveal' }, { type: 'edited', card: { ...card('a'), version: 1 } })
    expect(s.card).toMatchObject({ collection: null, collectionAfterReveal: 'Cases', version: 1 })
  })

  it('REQ-006 an edited answer of a choice card stays among its choices', () => {
    const c = card('a', 'decide', options)
    const next = readEdit(c, (name) => ({ instruction: 'i', text: 'a', cue: '', gloss: '', display: 'saaari', accept: '', form: '', note: '' })[name])
    expect(next.ok && next.prompt.options).toEqual(['saaari', 'sääri', 'sari'])
    expect(readEdit(c, (name) => ({ instruction: 'i', text: 'a', cue: '', gloss: '', display: 'sari', accept: '', form: '', note: '' })[name]).ok).toBe(false)
  })

  it('REQ-007 calls the other register a register and never an error', () => {
    const text = differs({ answer: { ...card('a').answer, register: 'spoken' } })
    expect(text).toContain('spoken')
    expect(text).not.toMatch(/wrong|error|incorrect|mistake/i)
  })

  it('REQ-018 Cmd+Z reaches undo from an answer field with nothing typed', () => {
    const press = { key: 'z', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false }
    expect(commandFor(press, 'fresh-answer', true)).toEqual({ type: 'undo' })
    expect(commandFor({ ...press, key: '1', metaKey: false, repeat: true }, 'page', true)).toBeNull()
  })
})

describe('REQ-008 the wizard by hand', () => {
  const base: NoteCard = { mode: 'typed', prompt: { lang: 'fi', instruction: 'Type', text: 'Kirja on ___.', cue: 'pöytä', gloss: null }, answer: card('a').answer }
  const filled = { ...base, answer: { ...base.answer, display: 'pöydällä', accept: ['pöydällä'] } }

  it('REQ-008 starts from the present card, and a choice card becomes a recall card', () => {
    expect(fieldsOf(filled)).toMatchObject({ cue: 'pöytä', display: 'pöydällä' })
    const simple = simplerFrom({ ...filled, mode: 'decide', prompt: { ...filled.prompt, options: ['a', 'b'] } })
    expect(simple.mode).toBe('flip')
    expect(simple.prompt.options).toBeUndefined()
  })

  it('REQ-008 asks for a cue, and for cards that differ', () => {
    expect(buildCue(filled, { ...fieldsOf(filled), cue: ' ' }).ok).toBe(false)
    expect(buildCue(filled, { ...fieldsOf(filled), cue: 'not under it' }).ok).toBe(true)
    const one = { base: filled, fields: fieldsOf(filled) }
    expect(buildSplit([one, one]).ok).toBe(false)
    const two = { base: filled, fields: { ...fieldsOf(filled), text: 'Se on ___.' } }
    expect(buildSplit([one, two])).toMatchObject({ ok: true, change: { kind: 'split' } })
  })

  it('REQ-008 takes an example, with no spoken line in English', () => {
    expect(buildExample('fi', { standard: '', spoken: '', gloss: '' }).ok).toBe(false)
    const built = buildExample('en', { standard: 'A sentence.', spoken: 'x', gloss: '' })
    expect(built).toMatchObject({ ok: true, change: { example: { spoken: null, gloss: null } } })
  })
})
