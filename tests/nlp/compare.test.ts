import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkAnswer } from '~/lib/nlp/check-answer'
import { compare } from '~/lib/nlp/compare'
import { loadAnalyzer, type FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { normalize } from '~/lib/nlp/normalize'
import { sentenceWords } from '~/lib/nlp/sentence'
import { spokenChanges } from '~/lib/nlp/spoken'
import type { CardAnswer, Example } from '~/lib/shared/card'

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.json') ? [join(dir, e.name)] : []))
type File = { body?: { sections: { examples: Example[] }[] }; notes?: { detail: { examples: Example[] }; cards: { answer: CardAnswer }[] }[] }
const content = [...files('src/content/chapters'), ...files('src/content/packs')].map((f) => JSON.parse(readFileSync(f, 'utf8')) as File)
const answers = content.flatMap((f) => (f.notes ?? []).flatMap((n) => n.cards.map((c) => c.answer)))
const examples = content.flatMap((f) => [
  ...(f.body?.sections ?? []).flatMap((s) => s.examples),
  ...(f.notes ?? []).flatMap((n) => [...n.detail.examples, ...n.cards.flatMap((c) => c.answer.examples)]),
])

const bare = (accept: string, extra: Partial<CardAnswer> = {}): CardAnswer => ({
  lang: 'fi', display: accept, accept: [accept], reject: [], lemma: null, features: null, form: null, note: null, examples: [], ...extra,
})
const named = (answer: CardAnswer, typed: string) => {
  const c = compare(answer, typed, analyzer)
  return c && [c.kind, c.label]
}

/** The card of the course that accepts `accept` for `lemma`. */
const course = (accept: string, lemma?: string): CardAnswer => {
  const found = answers.find((a) => a.accept[0] === accept && (lemma === undefined || a.lemma === lemma))
  if (!found) throw new Error(`No card in the course accepts ${accept}`)
  return found
}

describe('REQ-007 comparison on forms from the course', () => {
  it('REQ-007 names what differs between the pieces', () => {
    const c = compare(bare('pöydällä', { lemma: 'pöytä' }), 'Pöytällä.', analyzer)
    expect(c?.typed).toEqual([{ text: 'Pöy', changed: false }, { text: 't', changed: true }, { text: 'ällä', changed: false }])
    expect(c?.expected).toEqual([{ text: 'pöy', changed: false }, { text: 'd', changed: true }, { text: 'ällä', changed: false }])
    expect([c?.kind, c?.label]).toEqual(['gradation', 't→d'])
  })

  it('REQ-007 aligns by code points after NFC, over several words, with the closest form', () => {
    expect(compare(bare('pöydällä'), 'pöydällä'.normalize('NFD'), analyzer)?.typed).toEqual([{ text: 'pöydällä', changed: false }])
    const two = bare('en tiedä', { accept: ['en tiedä', 'en tiedä sitä'] })
    const c = compare(two, 'en tieda sitä', analyzer)
    expect(c?.expected.map((p) => p.text).join('')).toBe('en tiedä sitä')
    expect([c?.kind, c?.label]).toEqual(['harmony', 'a→ä'])
  })

  // [card's accepted form, its lemma, typed, kind, label]
  const PAIRS: [string, string | undefined, string, string, string | null][] = [
    ['ylhäältä', 'ylhäällä', 'ylhäälta', 'harmony', 'a→ä'],
    ['kodittomia', 'koditon', 'kodittomiä', 'harmony', 'ä→a'],
    ['kadun', 'katu', 'katun', 'gradation', 't→d'],
    ['asiakkaalle', 'asiakas', 'asiakaalle', 'gradation', 'k→kk'],
    ['halvempi', 'halpa', 'halpempi', 'gradation', 'p→v'],
    ['ylhäältä', 'ylhäällä', 'ylhältä', 'length', 'ä→ää'],
    ['avaimet', 'avain', 'avainet', 'other', null],
    ['naapurin', 'naapuri', 'naapuri', 'case', 'nominative, not genitive'],
    ['lapset', 'lapsi', 'lapsia', 'case', 'partitive, not nominative'],
    ['kodittomia', 'koditon', 'koditonta', 'case', 'singular, not plural'],
    ['naapurin', 'naapuri', 'nappuri', 'other', null],
    ['parempi', 'hyvä', 'hyvempi', 'other', null],
    ['asiakkaalle', 'asiakas', 'asiakkaalta', 'case', 'ablative, not allative'],
    ['asiakkaalle', 'asiakas', 'asiakkalle', 'length', 'a→aa'],
    ['asiakkaalle', 'asiakas', 'asiakkaalke', 'other', null],
    ['asiakkaalle', 'asiakas', 'aisakkaalle', 'letters', null],
    ['kodittomia', 'koditon', 'kodttomia', 'letters', null],
  ]
  it.each(PAIRS)('REQ-007 %s (%s), typed %s', (accept, lemma, typed, kind, label) => {
    expect(named(course(accept, lemma), typed)).toEqual([kind, label])
  })

  // Real words of the course with their forms: [expected, lemma, features, typed, kind, label]
  const FORMS: [string, string, Record<string, string> | null, string, string, string | null][] = [
    ['kukan', 'kukka', null, 'kukkan', 'gradation', 'kk→k'],
    ['kukka', 'kukka', null, 'kuka', 'length', 'k→kk'],
    ['kaupan', 'kauppa', null, 'kauppan', 'gradation', 'pp→p'],
    ['maton', 'matto', null, 'matton', 'gradation', 'tt→t'],
    ['pankin', 'pankki', null, 'pangin', 'other', null],
    ['kaupungin', 'kaupunki', null, 'kaupunkin', 'gradation', 'nk→ng'],
    ['rannalla', 'ranta', null, 'rantalla', 'gradation', 'nt→nn'],
    ['sillan', 'silta', null, 'siltan', 'gradation', 'lt→ll'],
    ['parran', 'parta', null, 'partan', 'gradation', 'rt→rr'],
    ['kammat', 'kampa', null, 'kampat', 'gradation', 'mp→mm'],
    ['jalan', 'jalka', null, 'jalkan', 'gradation', 'k→∅'],
    ['tapaan', 'tavata', null, 'tavaan', 'gradation', 'v→p'],
    ['rikkaan', 'rikas', null, 'rikaan', 'gradation', 'k→kk'],
    ['katua', 'katu', null, 'kattua', 'length', 'tt→t'],
    ['talossa', 'talo', { SIJAMUOTO: 'sisaolento', NUMBER: 'singular' }, 'talosta', 'case', 'elative, not inessive'],
    ['ovea', 'ovi', { SIJAMUOTO: 'osanto', NUMBER: 'singular' }, 'ovia', 'case', 'plural, not singular'],
    ['puhun', 'puhua', { PERSON: '1', NUMBER: 'singular', TENSE: 'present_simple' }, 'puhut', 'ending', 'second person, not first person'],
    ['puhuin', 'puhua', { PERSON: '1', NUMBER: 'singular', TENSE: 'past_imperfective' }, 'puhun', 'ending', 'present, not past'],
    ['puhun', 'puhua', { PERSON: '1', NUMBER: 'singular', TENSE: 'present_simple' }, 'puhua', 'ending', 'basic form'],
    ['tuulee', 'tuulla', null, 'tulee', 'length', 'u→uu'],
    ['sanoi', 'sanoa', { PERSON: '3', NUMBER: 'singular', TENSE: 'past_imperfective' }, 'sano', 'ending', null],
    ['talo', 'talo', null, 'auto', 'other', null],
    ['vedessä', 'vesi', null, 'vesessä', 'other', null],
    ['kaupoissa', 'kauppa', null, 'kaupossa', 'other', null],
    ['sinun', 'sinä', null, 'sun', 'register', 'spoken form'],
    ['minä olen', 'olla', null, 'mä oon', 'register', 'spoken form'],
    ['menemme', 'mennä', null, 'me mennään', 'register', 'spoken form'],
    ['punainen', 'punainen', null, 'punanen', 'register', 'spoken form'],
    ['sydän', 'sydän', null, 'syrän', 'register', 'regional form'],
    ['lehden', 'lehti', null, 'lehren', 'register', 'regional form'],
  ]
  it.each(FORMS)('REQ-007 %s, typed wrongly', (accept, lemma, features, typed, kind, label) => {
    expect(named(bare(accept, { lemma, features }), typed)).toEqual([kind, label])
  })

  it('REQ-007 without the analyser nothing is guessed about grammar or typing', () => {
    expect(compare(bare('naapurin'), 'naapuri', null)?.kind).toBe('other')
    expect(compare(bare('kukan'), 'kukkan', null)?.kind).toBe('other')
    expect(compare(bare('pöydällä'), 'pöydalla', null)?.kind).toBe('harmony')
  })

  it('REQ-007 English cards get no Finnish kinds', () => {
    const en = (accept: string, reject: string[] = []) => bare(accept, { lang: 'en', reject: reject.map((text) => ({ text, reason: 'no' })) })
    expect(named(en('make a decision'), 'do a decision')).toEqual(['collocation', 'do→make'])
    expect(named(en('heavy rain', ['strong rain']), 'strong rain')).toEqual(['collocation', 'strong→heavy'])
    expect(named(en('necessary'), 'neccessary')).toEqual(['letters', null])
    expect(named(en('receive'), 'recieve')).toEqual(['letters', null])
    expect(named(en('effect'), 'affect')).toEqual(['other', null])
    expect(named(en('interested in'), 'interested on')).toEqual(['other', null])
    expect(named(en('she makes'), 'she made')).toEqual(['other', null])
    expect(named(en('discrete', ['discreet']), 'discreet')).toEqual(['other', null])
  })

  it('REQ-007 every rejected form in the course keeps its reason and gets no false kind', () => {
    let count = 0
    const kinds = new Map<string, number>()
    for (const answer of answers) {
      for (const { text, reason } of answer.reject) {
        const got = checkAnswer(answer, text, analyzer)
        if (got.verdict === 'match') continue
        count++
        kinds.set(got.comparison?.kind ?? 'none', (kinds.get(got.comparison?.kind ?? 'none') ?? 0) + 1)
        if (normalize(text) === normalize(typedBack(got.comparison?.typed))) expect(got.reason).toBe(reason)
        if (answer.lang === 'en') expect(['collocation', 'letters', 'other']).toContain(got.comparison?.kind)
        else expect(got.comparison?.kind).not.toBe('collocation')
      }
    }
    expect(count).toBeGreaterThan(2000)
    console.log(Object.fromEntries(kinds))
  })

  it('REQ-010 a match has no comparison, and a pronoun in front is not marked', () => {
    const answer = bare('puhun', { lemma: 'puhua', features: { PERSON: '1', NUMBER: 'singular', TENSE: 'present_simple' } })
    expect(checkAnswer(answer, 'puhun', analyzer).comparison).toBeNull()
    expect(checkAnswer(answer, 'minä puhut', analyzer).comparison?.typed).toEqual([
      { text: 'minä puhu', changed: false },
      { text: 't', changed: true },
    ])
  })
})

const typedBack = (pieces: { text: string }[] | undefined) => (pieces ?? []).map((p) => p.text).join('')

describe('REQ-010 whole spoken sentences', () => {
  const pairs = [...new Map(examples.flatMap((e) => (e.spoken && normalize(e.spoken) !== normalize(e.standard) ? [[`${e.standard}|${e.spoken}`, e]] : []))).values()]
  const speech = (accept: string) => bare(accept, { register: 'spoken' })

  it('REQ-010 every spoken example is accepted where the standard sentence is the answer in speech', () => {
    // What the rules cannot lead to is another choice of words (*yritys*, *firma*), not a variant of them.
    const explained = pairs.filter((e) => !e.reworded && spokenChanges(e.standard, e.spoken ?? '', { regional: false, analyzer }))
    const failed = explained.filter((e) => checkAnswer(speech(e.standard), e.spoken ?? '', analyzer).verdict !== 'match')
    expect(failed.map((e) => `${e.standard} / ${e.spoken}`)).toEqual([])
    console.log({ pairs: pairs.length, reworded: pairs.filter((e) => e.reworded).length, explained: explained.length })
  })

  it('REQ-010 the standard sentence typed where speech is asked for is a mismatch, and register where the rules lead there', () => {
    const wrong: string[] = []
    let register = 0
    let compared = 0
    for (const e of pairs) {
      // Speech may leave *mä* out, and *sä* in a question, so a sentence that differs by nothing else is right both ways.
      const dropped = e.standard.includes('?') ? ['mä', 'sä'] : ['mä']
      if (sentenceWords(e.spoken ?? '').filter((w) => !dropped.includes(w)).join(' ') === sentenceWords(e.standard).join(' ')) continue
      compared++
      const got = checkAnswer(speech(e.spoken ?? ''), e.standard, analyzer)
      if (got.verdict === 'match') wrong.push(`${e.standard} / ${e.spoken}`)
      else if (got.comparison?.kind === 'register') register++
      else if (!e.reworded && spokenChanges(e.standard, e.spoken ?? '', { regional: false, analyzer })) wrong.push(`no kind: ${e.standard} / ${e.spoken}`)
    }
    expect(wrong).toEqual([])
    // The rest are other words or a reworded sentence, which no rule leads to.
    expect(register).toBeGreaterThan(compared * 0.6)
    console.log({ pairs: pairs.length, compared, register })
  })

  it('REQ-010 one spoken form stands for another, and a standard word for none', () => {
    expect(checkAnswer(speech('mä oon kotona'), 'mää oon kotona', analyzer).verdict).toBe('match')
    expect(checkAnswer(speech('mä oon kotona'), 'minä olen kotona', analyzer).comparison?.kind).toBe('register')
    expect(checkAnswer(bare('tiiä', { register: 'spoken', lemma: 'tietää', features: { MOOD: 'indicative' } }), 'tiedä', analyzer).verdict).toBe('mismatch')
  })
})
