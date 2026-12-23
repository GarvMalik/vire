import { describe, expect, it } from 'vitest'
import { DOTS_REASON, checkListed, differsOnlyInDots, normalize } from '~/lib/nlp/normalize'
import type { CardAnswer } from '~/lib/shared/card'

const card: CardAnswer = {
  lang: 'fi',
  display: 'pöydällä',
  accept: ['pöydällä', 'Tapaan hänet'],
  reject: [{ text: 'tavaan', reason: 'This means "I spell out".' }],
  lemma: 'pöytä',
  features: null,
  form: null,
  note: null,
  examples: [],
}

describe('REQ-010 normalisation', () => {
  it('ignores case, outer spaces and final punctuation', () => {
    expect(normalize('  Pöydällä?! ')).toBe('pöydällä')
    expect(normalize('talossa …')).toBe('talossa')
  })
  it('normalises to NFC', () => {
    expect(normalize('po\u0308yta\u0308')).toBe('pöytä')
  })
  it('keeps punctuation and spaces inside the answer', () => {
    expect(normalize("vaa'an, EU:ssa")).toBe("vaa'an, eu:ssa")
  })
})

describe('REQ-010 listed answers', () => {
  it('accepts a listed form and reports it as listed', () => {
    expect(checkListed(card, ' tapaan HÄNET. ')).toEqual({ verdict: 'match', matched: 'Tapaan hänet', reason: null })
  })
  it('refuses a rejected form with its own explanation, even if also accepted', () => {
    const both = { ...card, accept: [...card.accept, 'tavaan'] }
    expect(checkListed(both, 'Tavaan.')).toEqual({ verdict: 'mismatch', matched: null, reason: 'This means "I spell out".' })
  })
  it('says when only ä/a or ö/o differ', () => {
    expect(checkListed(card, 'poydalla')).toEqual({ verdict: 'mismatch', matched: null, reason: DOTS_REASON })
    expect(differsOnlyInDots('pöydällä', 'pöydalla')).toBe(true)
    expect(differsOnlyInDots('pöydällä', 'pöydällä')).toBe(false)
    expect(differsOnlyInDots('pöydällä', 'poydalle')).toBe(false)
  })
  it('refuses anything else without a reason', () => {
    expect(checkListed(card, 'pöydälle')).toEqual({ verdict: 'mismatch', matched: null, reason: null })
    expect(checkListed(card, '')).toEqual({ verdict: 'mismatch', matched: null, reason: null })
  })
})

describe('REQ-010 spelling variants that do not matter', () => {
  it('treats curly and straight apostrophes alike, and runs of spaces as one', () => {
    expect(normalize('vaa’an')).toBe("vaa'an")
    expect(normalize('Minä  menen\tkotiin.')).toBe('minä menen kotiin')
  })
})
