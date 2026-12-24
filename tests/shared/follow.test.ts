/** REQ-012: which cards change with the item they belong to. */
import { describe, expect, it } from 'vitest'
import type { CardAnswer, CardPrompt, Example } from '~/lib/shared/card'
import { followEdit, mentions, type ItemText } from '~/lib/shared/follow'

const example: Example = { standard: 'Talo on iso.', spoken: 'Talo on iso kyllä.', regional: null, gloss: 'The house is big.' }
const item: ItemText = { track: 'fi', lemma: 'talo', gloss: 'house', spoken: 'talo', nuance: 'A building.', examples: [example] }
const prompt = (over: Partial<CardPrompt> = {}): CardPrompt => ({ lang: 'fi', instruction: 'What does this mean?', text: 'talo', cue: null, gloss: null, ...over })
const answer = (over: Partial<CardAnswer> = {}): CardAnswer => ({
  lang: 'en', display: 'house', accept: ['house'], reject: [], lemma: null, features: null, form: '*talo*, noun', note: null, examples: [example], ...over,
})
const card = (p: Partial<CardPrompt> = {}, a: Partial<CardAnswer> = {}) => ({ prompt: prompt(p), answer: answer(a) })
const reverse = card({ lang: 'en', text: 'house' }, { lang: 'fi', display: 'talo', accept: ['talo'], lemma: 'talo' })
const gap = card({ text: '___ on iso.', cue: 'talo', gloss: 'The house is big.' }, { lang: 'fi', display: 'Talo', accept: ['Talo'], lemma: 'talo' })

describe('a card after its item was edited', () => {
  it('REQ-012 follows a new meaning, in both directions, and keeps other accepted answers', () => {
    const after = { ...item, gloss: 'building' }
    const flip = card({}, { accept: ['house', 'home'], reject: [{ text: 'building', reason: 'Too wide.' }, { text: 'hut', reason: 'Too small.' }] })
    expect(followEdit(flip, item, after)).toEqual({
      prompt: flip.prompt,
      answer: { ...flip.answer, display: 'building', accept: ['building', 'home'], reject: [{ text: 'hut', reason: 'Too small.' }] },
    })
    expect(followEdit(reverse, item, after)?.prompt.text).toBe('building')
    expect(followEdit(reverse, item, after)?.answer).toEqual(reverse.answer)
  })

  it('REQ-012 follows a new word, without the grammar line of the old one', () => {
    const after = { ...item, lemma: 'rakennus' }
    expect(followEdit(card(), item, after)).toMatchObject({ prompt: { text: 'rakennus' }, answer: { display: 'house', form: null } })
    expect(followEdit(reverse, item, after)?.answer).toMatchObject({ display: 'rakennus', accept: ['rakennus'], lemma: 'rakennus' })
  })

  it('REQ-029 a card that asked with a picture asks by the meaning once the word is another', () => {
    const shown = (display: string) => card({ text: 'Kuvassa on ___.', cue: 't…', picture: { name: 'talo', alt: 'a house' } }, { lang: 'fi', display, accept: [display], reject: [{ text: 'koti', reason: 'A home.' }], lemma: 'talo' })
    const next = followEdit(shown('talo'), item, { ...item, lemma: 'koti', gloss: 'home' })
    expect(next).toMatchObject({ prompt: { gloss: 'home', cue: null }, answer: { display: 'koti', accept: ['koti'], reject: [], lemma: null } })
    expect(next?.prompt).not.toHaveProperty('picture')
    // Another form of the old word stays the answer, and only its picture goes.
    const form = followEdit(shown('talot'), item, { ...item, lemma: 'koti' })
    expect(form).toMatchObject({ prompt: { gloss: 'a house' }, answer: { display: 'talot' } })
    expect(form?.prompt).not.toHaveProperty('picture')
    expect(followEdit(shown('talo'), item, { ...item, gloss: 'building' })).toBeNull()
  })

  it('REQ-012 leaves a card with wording of its own', () => {
    const after = { ...item, lemma: 'koti', gloss: 'home' }
    expect(followEdit(gap, item, after)).toBeNull()
    expect(followEdit(card({ text: 'Talossa' }, { display: 'in the house' }), item, after)).toBeNull()
    expect(followEdit(card({}, { display: 'a house I wrote myself' }), item, after)).toBeNull()
    expect(followEdit(card({ options: ['house', 'home'] }), item, after)).toBeNull()
    // Nor does an answer go away with the meaning.
    expect(followEdit(card(), item, { ...item, gloss: null })).toBeNull()
  })

  it('REQ-012 follows an example, but not in the card that is made from its sentence', () => {
    const next = { ...example, standard: 'Tämä talo on iso.', gloss: 'This house is big.' }
    const after = { ...item, examples: [next] }
    expect(followEdit(card(), item, after)?.answer.examples).toEqual([next])
    expect(followEdit(gap, item, after)).toBeNull()
    const sentence = card({ text: example.standard }, { display: example.gloss!, accept: [example.gloss!] })
    expect(followEdit(sentence, item, after)).toMatchObject({ prompt: { text: next.standard }, answer: { display: next.gloss, examples: [next] } })
    const spoken = card({ text: example.standard, gloss: example.gloss }, { lang: 'fi', display: example.spoken!, accept: [example.spoken!, 'muu'], register: 'spoken' })
    expect(followEdit(spoken, item, { ...item, examples: [{ ...example, spoken: 'Se talo on iso.' }] })?.answer.accept).toEqual(['Se talo on iso.', 'muu'])
    // Only the translation: that the gap card shows too.
    const translated = followEdit(gap, item, { ...item, examples: [{ ...example, gloss: 'The house is large.' }] })
    expect(translated).toMatchObject({ prompt: { text: '___ on iso.', gloss: 'The house is large.' }, answer: { examples: [{ gloss: 'The house is large.' }] } })
    expect(followEdit(card(), item, { ...item, examples: [] })?.answer.examples).toEqual([])
  })

  it('REQ-012 follows a note that the card copied, and changes nothing without a reason', () => {
    const copied = card({}, { note: { text: 'A building.', contrast: null } })
    expect(followEdit(copied, item, { ...item, nuance: 'Any building.' })?.answer.note).toEqual({ text: 'Any building.', contrast: null })
    expect(followEdit(copied, item, { ...item, nuance: null })?.answer.note).toBeNull()
    expect(followEdit(card(), item, { ...item, nuance: 'Any building.' })).toBeNull()
    expect(followEdit(copied, item, { ...item })).toBeNull()
  })

  it('REQ-012 tells a word from a meaning that is written the same', () => {
    const radio: ItemText = { ...item, lemma: 'radio', gloss: 'radio', spoken: null, examples: [] }
    const flip = card({ text: 'radio' }, { display: 'radio', accept: ['radio'], examples: [] })
    expect(followEdit(flip, radio, { ...radio, gloss: 'wireless' })).toMatchObject({ prompt: { text: 'radio' }, answer: { display: 'wireless' } })
    const back = card({ lang: 'en', text: 'radio' }, { lang: 'fi', display: 'radio', accept: ['radio'], examples: [] })
    expect(followEdit(back, radio, { ...radio, gloss: 'wireless' })).toMatchObject({ prompt: { text: 'wireless' }, answer: { display: 'radio' } })
  })

  it('REQ-012 finds the old text as a whole word', () => {
    expect(mentions(gap, 'talo')).toBe(true)
    expect(mentions(card({ text: 'Talossa', cue: null }, { display: 'x', form: null, examples: [] }), 'talo')).toBe(false)
  })
})
