import { Voikko } from '@yongsk0066/voikko'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CardAnswer, CardPrompt, splitForms } from '~/lib/shared/card'
import { STARTER_NOTES } from '~/lib/shared/fixtures/starter'

let voikko: Voikko
beforeAll(async () => void (voikko = await Voikko.init()))
afterAll(() => voikko.terminate())
const cards = STARTER_NOTES.flatMap((n) => n.cards.map((c) => ({ key: `${n.key}/${c.mode}`, ...c })))

describe('starter notes', () => {
  it.each(cards)('$key fits the schema', ({ prompt, answer }) => {
    CardPrompt.parse(prompt)
    CardAnswer.parse(answer)
  })
  it.each(cards.filter((c) => c.answer.features))('$key: the analyser finds the lemma and features', ({ answer }) => {
    const found = voikko.analyze(answer.accept[0]!) as unknown as Record<string, string>[]
    expect(found.some((a) => a.BASEFORM === answer.lemma && Object.entries(answer.features!).every(([k, v]) => a[k] === v))).toBe(true)
  })
  it('knows every word in the standard Finnish examples', () => {
    const texts = cards.flatMap((c) => c.answer.examples.filter((e) => e.gloss).map((e) => e.standard))
    const unknown = texts.flatMap((t) => t.split(/[^\p{L}]+/u)).filter((w) => w && !voikko.spell(w))
    expect(unknown).toEqual([])
  })
})

describe('splitForms', () => {
  it('separates cited forms from running text', () => {
    expect(splitForms('The ending *-lla* closes it: *t* becomes *d*.')).toEqual([
      { text: 'The ending ', form: false }, { text: '-lla', form: true }, { text: ' closes it: ', form: false },
      { text: 't', form: true }, { text: ' becomes ', form: false }, { text: 'd', form: true }, { text: '.', form: false },
    ])
    expect(splitForms('No marks')).toEqual([{ text: 'No marks', form: false }])
  })
})

it('starter cards use curly apostrophes and closed *form* marks', () => {
  const texts: string[] = []
  JSON.stringify(STARTER_NOTES, (_key, value: unknown) => (typeof value === 'string' && texts.push(value), value))
  expect(texts.filter((t) => t.includes("'"))).toEqual([])
  expect(texts.filter((t) => (t.match(/\*/g)?.length ?? 0) % 2 === 1)).toEqual([])
})
