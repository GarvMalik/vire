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
    expect(next.ok && next.answer.accept).toEqual(['pöydän päällä', 'pöydällä'])
    const flip = edit({ display: 'on top of the table', accept: 'pöydällä' }, 'flip')
    expect(flip.ok && flip.answer.accept).toEqual(['on top of the table', 'pöydällä'])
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
