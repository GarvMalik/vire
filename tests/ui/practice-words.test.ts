/** What the exercises say about an answer (REQ-035, R7.3.1). */
import { describe, expect, it } from 'vitest'
import { gapRemark, missing, remarks } from '~/components/finnish/practice-words'
import type { AnswerCheck } from '~/lib/shared/study'
import type { BuildCheck, BuildExercise } from '~/lib/shared/practice'

const build: BuildExercise = {
  kind: 'build', slug: 'x', gloss: 'We aren’t selling the flat.', end: '.', orders: [[0, 1]], rule: { text: 'r', contrast: null },
  pieces: [{ text: 'emme myy' }, { text: 'asuntoa', form: { base: 'asunto', accept: ['asuntoa'], reject: [], lemma: 'asunto', features: {} } }, { text: 'vielä' }],
}
const wrong = (reason: string | null): AnswerCheck => ({ verdict: 'mismatch', matched: null, reason, comparison: null })
const placed = [{ piece: 1, form: ' asunnon ' }, { piece: 0, form: null }, { piece: 2, form: null }]
const check = (extra: Partial<BuildCheck>): BuildCheck => ({ right: false, knownOrder: true, otherwise: null, forms: [], ...extra })

describe('REQ-035 words of the exercises', () => {
  it('R7.3.1 says what is still to do before a sentence can be checked', () => {
    expect(missing(build, [])).toBe('3 pieces are not in the sentence yet.')
    expect(missing(build, placed.slice(0, 2))).toBe('One piece is not in the sentence yet.')
    expect(missing(build, [{ piece: 1, form: ' ' }, ...placed.slice(1)])).toBe('*asunto* still needs its form.')
    expect(missing(build, placed)).toBeNull()
  })

  it('R7.3.1 says which of the two is wrong, the form or the order', () => {
    const forms = [{ piece: 1, check: wrong('the sentence is negative') }]
    expect(remarks(check({ forms }), placed)).toEqual(['*asunnon* is not the form that fits here. The sentence is negative.', 'The order is right.'])
    const order = remarks(check({ knownOrder: false }), placed)
    expect(order[0]).toBe('Every form is right.')
    expect(order[1]).toContain('it can still be right')
    expect(remarks(check({ knownOrder: false, otherwise: 'That says ‘x’.' }), placed)[1]).toBe('This order is Finnish, but it says something else. That says ‘x’.')
  })

  it('REQ-035 shows an asterisk that was typed, and does not take it for a mark', () => {
    expect(gapRemark(wrong(null), 'laul*oi*vat')).toBe('*laul∗oi∗vat* is not the form that fits here.')
  })

  it('REQ-035 has no praise, and never calls Finnish order wrong', () => {
    const all = [gapRemark(wrong(null), 'x'), ...remarks(check({ knownOrder: false, forms: [{ piece: 1, check: wrong(null) }] }), placed), ...remarks(check({ knownOrder: false }), placed)].join(' ')
    expect(all).not.toMatch(/great|well done|good job|excellent|perfect|oops|incorrect|\bwrong\b/i)
  })
})
