/** Whole-sentence answers, on every register card of the course. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkAnswer } from '~/lib/nlp/check-answer'
import { loadAnalyzer, type FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { sentenceWords } from '~/lib/nlp/sentence'
import type { CardAnswer, CardPrompt } from '~/lib/shared/card'

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []))
type File = { notes?: { cards: { mode: string; prompt: CardPrompt; answer: CardAnswer }[] }[] }
const cards = files('src/content').flatMap((f) => ((JSON.parse(readFileSync(f, 'utf8')) as File).notes ?? []).flatMap((n) => n.cards.filter((c) => c.mode === 'register')))

const sentence = (accept: string, register: 'standard' | 'spoken' = 'standard'): CardAnswer => ({
  lang: 'fi', display: accept, register, accept: [accept], reject: [], lemma: null, features: null, form: null, note: null, examples: [],
})
const verdict = (answer: CardAnswer, typed: string) => checkAnswer(answer, typed, analyzer).verdict

const PERSONS = [['minä', '1', 'singular'], ['sinä', '2', 'singular'], ['me', '1', 'plural'], ['te', '2', 'plural']] as const
const SPOKEN_PRONOUNS = ['mä', 'sä']

/** The first verb that shows a first or second person, with the pronoun that goes with it. */
function verbOf(words: string[]) {
  for (const [i, word] of words.entries()) {
    const readings = analyzer.analyse(word).filter((a) => (a.features.CLASS === 'teonsana' || a.features.CLASS === 'kieltosana') && a.features.MOOD !== 'imperative')
    const found = PERSONS.find(([, person, number]) => readings.some((a) => a.features.PERSON === person && a.features.NUMBER === number))
    if (found) return { i, pronoun: found[0] }
  }
  return null
}
const insert = (words: string[], i: number, word: string) => [...words.slice(0, i), word, ...words.slice(i)].join(' ')
const without = (words: string[], i: number) => words.filter((_, j) => j !== i).join(' ')
const hasPronoun = (words: string[]) => words.some((w) => ['minä', 'sinä', 'me', 'te', 'mä', 'sä', 'hän', 'he', 'se', 'ne'].includes(w))

describe('REQ-010 register sentences', () => {
  it('REQ-010 every accepted sentence is accepted with or without its inner punctuation', () => {
    expect(cards.length).toBeGreaterThanOrEqual(80)
    const failed = cards.flatMap((c) =>
      c.answer.accept.filter((a) => verdict(c.answer, sentenceWords(a).join(' ')) !== 'match' || verdict(c.answer, a) !== 'match'),
    )
    expect(failed).toEqual([])
  })

  it('REQ-010 a sentence in the other register is never a match', () => {
    const failed = cards.filter((c) => !c.answer.accept.some((a) => sentenceWords(a).join(' ') === sentenceWords(c.prompt.text).join(' ')) && verdict(c.answer, c.prompt.text) === 'match')
    // Speech may drop a pronoun or say a word as it is written, so only standard answers are certain to differ.
    expect(failed.filter((c) => c.answer.register === 'standard').map((c) => c.prompt.text)).toEqual([])
  })

  it('REQ-010 standard: a subject pronoun the verb shows may be added or left out, and a wrong one may not', () => {
    const failed: string[] = []
    let added = 0
    let dropped = 0
    for (const c of cards.filter((c) => c.answer.register === 'standard')) {
      for (const accept of c.answer.accept) {
        const words = sentenceWords(accept)
        const at = words.findIndex((w) => PERSONS.some(([p]) => p === w))
        if (at >= 0) {
          const next = verbOf(words.slice(at + 1))?.i === 0
          const behind = at > 0 && verbOf(words.slice(at - 1, at))?.pronoun === words[at]
          if (!next && !behind) continue
          dropped++
          if (verdict(c.answer, without(words, at)) !== 'match') failed.push(`drop: ${accept}`)
          continue
        }
        const verb = verbOf(words)
        if (!verb || hasPronoun(words)) continue
        added++
        if (verdict(c.answer, insert(words, verb.i, verb.pronoun)) !== 'match') failed.push(`add: ${insert(words, verb.i, verb.pronoun)}`)
        for (const [other] of PERSONS.filter(([p]) => p !== verb.pronoun))
          for (const i of [verb.i, verb.i + 1]) if (verdict(c.answer, insert(words, i, other)) === 'match') failed.push(`wrong person: ${insert(words, i, other)}`)
        for (const other of ['hän', 'he', 'mä', 'sä']) if (verdict(c.answer, insert(words, verb.i, other)) === 'match') failed.push(`wrong: ${insert(words, verb.i, other)}`)
      }
    }
    expect(failed).toEqual([])
    console.log({ added, dropped })
    expect(added).toBeGreaterThan(10)
  })

  it('REQ-010 speech: *mä* may be left out, *me* never, and no pronoun of the wrong person', () => {
    const failed: string[] = []
    let dropped = 0
    for (const c of cards.filter((c) => c.answer.register === 'spoken')) {
      for (const accept of c.answer.accept) {
        const words = sentenceWords(accept)
        for (const [i, word] of words.entries()) {
          if (word === 'mä' && words[i + 1] !== undefined) {
            dropped++
            if (verdict(c.answer, without(words, i)) !== 'match') failed.push(`drop mä: ${accept}`)
            if (verdict(c.answer, [...words.slice(0, i), 'sä', ...words.slice(i + 1)].join(' ')) === 'match') failed.push(`sä for mä: ${accept}`)
          }
          if (['me', 'se', 'ne'].includes(word) && !c.answer.accept.some((a) => sentenceWords(a).join(' ') === without(words, i)) && verdict(c.answer, without(words, i)) === 'match')
            failed.push(`dropped ${word}: ${accept}`)
        }
        // In front of a sentence that does not begin with its verb, a pronoun has nothing to agree with.
        if (!hasPronoun(words) && /^(?:mäkin|mun|sun|ihmiset|avaimet|millon|syödään)$/u.test(words[0] ?? ''))
          for (const p of SPOKEN_PRONOUNS) if (verdict(c.answer, `${p} ${words.join(' ')}`) === 'match') failed.push(`added ${p}: ${accept}`)
      }
    }
    expect(failed).toEqual([])
    console.log({ dropped })
    expect(dropped).toBeGreaterThan(5)
  })

  it.each<[string, 'standard' | 'spoken', string]>([
    ['Soitan, kun olen kotona.', 'standard', 'Soitan kun olen kotona'],
    ['Soitan, kun olen kotona.', 'standard', 'Minä soitan kun minä olen kotona'],
    ['En tiedä vielä.', 'standard', 'Minä en tiedä vielä.'],
    ['En tiedä vielä.', 'standard', 'En minä tiedä vielä.'],
    ['Miten sinä voit?', 'standard', 'Miten voit?'],
    ['Voitko kirjoittaa sen tähän?', 'standard', 'Voitko sinä kirjoittaa sen tähän?'],
    ['Olemme muuttaneet Ouluun.', 'standard', 'Me olemme muuttaneet Ouluun.'],
    ['Mä oon kotona.', 'spoken', 'Oon kotona.'],
    ['Mä tarviin uuden puhelimen.', 'spoken', 'Tarviin uuden puhelimen.'],
    ['En mä tarvii mitään.', 'spoken', 'En tarvii mitään.'],
    ['Miks sä oot noin hiljaa?', 'spoken', 'Miks oot noin hiljaa?'],
    ['Millon sä tuut kotiin?', 'spoken', 'Millon tuut kotiin?'],
    ['Haluutko sä teetä?', 'spoken', 'Haluutko teetä?'],
    ['Ku mä oon kotona, mä soitan.', 'spoken', 'Ku oon kotona, soitan.'],
    ['Miten sinä voit?', 'standard', 'Miten voit?'],
    ['Jos olisit soittanut, olisin tullut.', 'standard', 'Jos sinä olisit soittanut, minä olisin tullut.'],
  ])('REQ-010 %s (%s) takes %s', (accept, register, typed) => {
    expect(verdict(sentence(accept, register), typed)).toBe('match')
  })

  it.each<[string, 'standard' | 'spoken', string]>([
    ['Menen kouluun.', 'standard', 'Sinä menen kouluun.'],
    ['En tiedä vielä.', 'standard', 'En sinä tiedä vielä.'],
    ['En tiedä vielä.', 'standard', 'Sinä en tiedä vielä.'],
    ['En tiedä vielä.', 'standard', 'Minä en minä tiedä vielä.'],
    ['Menemme nyt.', 'standard', 'Me mennään nyt.'],
    ['Hän tulee huomenna.', 'standard', 'Tulee huomenna.'],
    ['Mä meen kouluun.', 'spoken', 'Mä meet kouluun.'],
    ['Me mennään nyt.', 'spoken', 'Mennään nyt.'],
    ['Se tulee huomenna.', 'spoken', 'Tulee huomenna.'],
    ['Sä oot aina myöhässä.', 'spoken', 'Oot aina myöhässä.'],
    ['Haluuks sä teetä?', 'spoken', 'Haluuks teetä?'],
    ['Mä oon kotona.', 'spoken', 'Minä oon kotona.'],
    ['Mä oon kotona.', 'spoken', 'Olen kotona.'],
    ['Mun täytyy lähtee.', 'spoken', 'Mä mun täytyy lähtee.'],
    ['Mäkin haluun kahvii.', 'spoken', 'Mä mäkin haluun kahvii.'],
  ])('REQ-010 %s (%s) refuses %s', (accept, register, typed) => {
    expect(verdict(sentence(accept, register), typed)).toBe('mismatch')
  })

  it('REQ-010 a rejected sentence stays rejected without its comma, and a possessive pronoun is not a subject', () => {
    const answer = { ...sentence('Soitan, kun olen kotona.'), reject: [{ text: 'Soitan, ku olen kotona.', reason: '*ku* is speech.' }] }
    expect(checkAnswer(answer, 'Soitan ku olen kotona', analyzer)).toMatchObject({ verdict: 'mismatch', reason: '*ku* is speech.' })
    expect(verdict(sentence('Mielestäni se on kallis.'), 'Minun mielestäni se on kallis.')).toBe('mismatch')
  })
})
