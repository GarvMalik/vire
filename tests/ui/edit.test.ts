import { describe, expect, it } from 'vitest'
import { LIMITS, readEdit, type EditField } from '~/components/review/edit'
import { plainGloss } from '~/components/review/format'
import { CardAnswer, CardPrompt } from '~/lib/shared/card'

const card = {
  mode: 'typed' as const,
  prompt: { lang: 'fi' as const, instruction: 'Type the missing form', text: 'Kirja on ___.', cue: 'pöytä', gloss: null },
  answer: { lang: 'fi' as const, display: 'pöydällä', accept: ['pöydällä'], reject: [], lemma: 'pöytä', features: null, form: null, note: null, examples: [] },
}

const filled: Record<EditField, string> = { instruction: 'Type the missing form', text: 'Kirja on ___.', cue: 'pöytä', gloss: '', display: 'pöydällä', accept: 'pöydällä', form: '', note: '' }
const edit = (changes: Partial<Record<EditField, string>>, mode: 'typed' | 'flip' = 'typed') => readEdit({ ...card, mode }, (name) => ({ ...filled, ...changes })[name])
const message = (result: ReturnType<typeof edit>) => (result.ok ? '' : result.message)

describe('card edit', () => {
  it('REQ-007 always accepts the answer that is shown', () => {
    const next = edit({ display: 'pöydän päällä' })
    expect(next.ok && next.answer.accept).toEqual(['pöydän päällä'])
    const flip = edit({ display: 'on top of the table', accept: 'pöydällä' }, 'flip')
    expect(flip.ok && flip.answer.accept).toEqual(['on top of the table'])
  })

  const taught = {
    ...card,
    answer: { ...card.answer, accept: ['pöydällä', 'pöydälläni'], features: { SIJAMUOTO: 'ulko_olento', NUMBER: 'singular' }, reject: [{ text: 'pöydässä', reason: 'Inside, not on.' }] },
  }
  const change = (changes: Partial<Record<EditField, string>>) => {
    const next = readEdit(taught, (name) => ({ ...filled, accept: 'pöydällä\npöydälläni', ...changes })[name])
    if (!next.ok) throw new Error(next.message)
    return next.answer
  }

  it('REQ-010 a new answer leaves nothing of the old one behind', () => {
    expect(change({ display: 'pöydälle' })).toMatchObject({ accept: ['pöydälle'], lemma: null, features: null, reject: [] })
  })

  it('REQ-010 QA5-37 the pair under the rule goes when it shows the old answer, and stays when it does not', () => {
    const pair = (b: string) => ({ a: 'pöytää', aGloss: null, b, bGloss: null })
    const after = (b: string, display: string) => {
      const next = readEdit({ ...taught, answer: { ...taught.answer, note: { text: 'On a surface: -lla.', contrast: pair(b) } } }, (name) => ({ ...filled, note: 'On a surface: -lla.', display })[name])
      return next.ok && next.answer.note
    }
    expect(after('Kirja on pöydällä.', 'lattialla')).toEqual({ text: 'On a surface: -lla.', contrast: null })
    expect(after('Kirja on tuolilla.', 'lattialla')).toEqual({ text: 'On a surface: -lla.', contrast: pair('Kirja on tuolilla.') })
    expect(after('Kirja on pöydällä.', 'pöydällä')).toEqual({ text: 'On a surface: -lla.', contrast: pair('Kirja on pöydällä.') })
  })

  it('REQ-010 a list the user has written in is taken as it stands', () => {
    expect(change({ display: 'pöydälle', accept: 'pöydällä\npöydälleni' }).accept).toEqual(['pöydälle', 'pöydällä', 'pöydälleni'])
  })

  it('REQ-010 an edit that leaves the answer, or changes only its capitals, keeps what is known about it', () => {
    expect(change({ note: 'My own rule' })).toEqual({ ...taught.answer, note: { text: 'My own rule', contrast: null } })
    expect(change({ display: 'Pöydällä' })).toMatchObject({ lemma: 'pöytä', features: taught.answer.features, reject: taught.answer.reject, accept: ['Pöydällä', 'pöydällä', 'pöydälläni'] })
  })

  it('REQ-029 another answer takes the picture away, and its English stays as the question', () => {
    const shown = { ...card, prompt: { ...card.prompt, picture: { name: 'poyta', alt: 'a table' } } }
    const prompt = (changes: Partial<Record<EditField, string>>) => {
      const next = readEdit(shown, (name) => ({ ...filled, ...changes })[name])
      return next.ok ? next.prompt : null
    }
    expect(prompt({ note: 'My own rule' })).toMatchObject({ gloss: null, picture: { name: 'poyta' } })
    expect(prompt({ display: 'tuolilla' })).toMatchObject({ gloss: 'a table' })
    expect(prompt({ display: 'tuolilla' })).not.toHaveProperty('picture')
    // The first letters and "Name what the picture shows" were about the old word. The user's own wording stays.
    expect(prompt({ display: 'tuolilla' })).toMatchObject({ instruction: 'Type the word for this', cue: null })
    expect(prompt({ display: 'tuolilla', cue: 'tuo…', instruction: 'Mine' })).toMatchObject({ instruction: 'Mine', cue: 'tuo…' })
  })

  it('REQ-010 a form the user starts to accept is no longer refused', () => {
    expect(change({ accept: 'pöydällä\npöydässä' })).toMatchObject({ accept: ['pöydällä', 'pöydässä'], reject: [] })
  })

  it('REQ-007 refuses a typed card that could never be answered, and says why', () => {
    expect(message(edit({ text: 'Kirja on.' }))).toContain('___')
    expect(message(edit({ accept: ' \n ' }))).toContain('Accepted typed answers')
    expect(edit({ text: 'pöydällä', accept: '' }, 'flip').ok).toBe(true)
  })

  it('names the field that is too long, with its own limit', () => {
    expect(message(edit({ note: 'a'.repeat(1000) }))).toBe('Rule note is too long: 1,000 characters, and the limit is 900.')
    expect(message(edit({ cue: 'a'.repeat(601) }))).toContain('Cue is too long')
    expect(message(edit({ display: ' ' }))).toBe('Answer cannot be empty.')
  })

  it('keeps the limits of the card schema', () => {
    const note = (n: number) => CardAnswer.safeParse({ ...card.answer, note: { text: 'a'.repeat(n), contrast: null } }).success
    expect([note(LIMITS.note[1]), note(LIMITS.note[1] + 1)]).toEqual([true, false])
    const cue = (n: number) => CardPrompt.safeParse({ ...card.prompt, cue: 'a'.repeat(n) }).success
    expect([cue(LIMITS.cue[1]), cue(LIMITS.cue[1] + 1)]).toEqual([true, false])
  })

  it('quotes a gloss once, with curly apostrophes', () => {
    expect(plainGloss("I'm going to bed.")).toBe('I’m going to bed.')
    expect(plainGloss("'I'm going to bed.'")).toBe('I’m going to bed.')
    expect(plainGloss('‘on the table’')).toBe('on the table')
  })
})
