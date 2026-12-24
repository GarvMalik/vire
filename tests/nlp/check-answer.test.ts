import { beforeAll, describe, expect, it } from 'vitest'
import type { CardAnswer } from '~/lib/shared/card'
import { checkAnswer } from '~/lib/nlp/check-answer'
import { loadAnalyzer, type FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { DOTS_REASON } from '~/lib/nlp/normalize'
import { explainSpoken } from '~/lib/nlp/spoken'

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})

const card = (accept: string, lemma: string | null = null, features: Record<string, string> | null = null, reject: CardAnswer['reject'] = []): CardAnswer => ({
  lang: 'fi', display: accept, accept: [accept], reject, lemma, features, form: null, note: null, examples: [],
})
const partitive = { SIJAMUOTO: 'osanto', NUMBER: 'singular' }
const first = { PERSON: '1', NUMBER: 'singular', TENSE: 'present_simple' }
const verdict = (answer: CardAnswer, typed: string, speech = false) => checkAnswer(speech ? { ...answer, register: 'spoken' } : answer, typed, analyzer).verdict

describe('REQ-010 traps', () => {
  it('REQ-010 particles and the two E infinitives are told apart', () => {
    const now = { PERSON: '3', NUMBER: 'singular', TENSE: 'present_simple' }
    expect(verdict(card('onkohan', 'olla', { ...now, KYSYMYSLIITE: 'true', CLITIC: 'han' }), 'onko')).toBe('mismatch')
    expect(verdict(card('onko', 'olla', { ...now, KYSYMYSLIITE: 'true' }), 'onkohan')).toBe('mismatch')
    expect(verdict(card('on', 'olla', now), 'onhan')).toBe('mismatch')
    const how = { MOOD: 'E-infinitive', SIJAMUOTO: 'keinonto' }
    expect(verdict(card('juosten', 'juosta', how), 'juostessa')).toBe('mismatch')
    expect(checkAnswer(card('juosten', 'juosta', how), 'juostessa', analyzer).reason).toBe('*juostessa* is the inessive E infinitive of *juosta*. What is asked for is the instructive E infinitive.')
  })

  it('REQ-010 the form after the negative verb is not called an imperative', () => {
    const { reason } = checkAnswer(card('mene', 'mennä', { NEGATIVE: 'both', TENSE: 'present_simple' }), 'menen', analyzer)
    expect(reason).toBe('*menen* is the first person singular present of *mennä*. What is asked for is the form that follows the negative verb.')
  })

  it('REQ-010 ovea and ovia', () => {
    const answer = card('ovea', 'ovi', partitive)
    expect(verdict(answer, 'Ovea.')).toBe('match')
    const wrong = checkAnswer(answer, 'ovia', analyzer)
    expect(wrong.verdict).toBe('mismatch')
    expect(wrong.reason).toBe('*ovia* is the plural partitive of *ovi*. What is asked for is the singular partitive.')
  })

  it('REQ-010 tapaan and tavaan, and a rejected form wins over the analyser', () => {
    const answer = card('tapaan', 'tavata', first, [{ text: 'tavaan', reason: '*tavaan* means I spell out.' }])
    expect(verdict(answer, 'tapaan')).toBe('match')
    expect(checkAnswer(answer, 'tavaan', analyzer).reason).toBe('*tavaan* means I spell out.')
    // The analyser alone would take it, which is why the card lists it.
    expect(verdict(card('tapaan', 'tavata', first), 'tavaan')).toBe('match')
  })

  it('REQ-010 mettä is a word, but not the partitive of metsä', () => {
    const answer = card('metsää', 'metsä', partitive)
    expect(verdict(answer, 'mettä')).toBe('mismatch')
    expect(checkAnswer(answer, 'mettä', analyzer).reason).toContain('*mesi*')
    expect(verdict(answer, 'mettää', true)).toBe('match')
    expect(verdict(answer, 'mettää')).toBe('mismatch')
  })

  it('REQ-010 toi is the past of tuoda, and tuo only in speech', () => {
    const pronoun = card('tuo', 'tuo', { SIJAMUOTO: 'nimento', NUMBER: 'singular' })
    expect(verdict(pronoun, 'toi')).toBe('mismatch')
    expect(verdict(pronoun, 'toi', true)).toBe('match')
    expect(verdict(card('toi', 'tuoda', { PERSON: '3', TENSE: 'past_imperfective' }), 'toi')).toBe('match')
  })

  it('REQ-010 ä and a are different letters, in every step', () => {
    const answer = card('pöydällä', 'pöytä', { SIJAMUOTO: 'ulkoolento', NUMBER: 'singular' })
    for (const speech of [false, true]) {
      expect(checkAnswer(speech ? { ...answer, register: 'spoken' } : answer, 'pöydalla', analyzer)).toMatchObject({ verdict: 'mismatch', matched: null, reason: DOTS_REASON })
    }
  })

  it('REQ-010 an added clitic, suffix or mood is not the same form', () => {
    expect(verdict(card('talossa', 'talo', { SIJAMUOTO: 'sisaolento' }), 'talossani')).toBe('mismatch')
    expect(verdict(card('talossa', 'talo', { SIJAMUOTO: 'sisaolento' }), 'talossako')).toBe('mismatch')
    expect(verdict(card('tulen', 'tulla', first), 'tulisin')).toBe('mismatch')
  })

  it('REQ-010 takes an unlisted form with the same lemma and features, and names with any case', () => {
    expect(verdict(card('omenien', 'omena', { SIJAMUOTO: 'omanto', NUMBER: 'plural' }), 'omenoiden')).toBe('match')
    expect(verdict(card('Turussa', 'Turku', { SIJAMUOTO: 'sisaolento' }), 'turussa')).toBe('match')
  })

  it('REQ-010 takes the pronoun that belongs to the form, and no other', () => {
    const puhun = card('puhun', 'puhua', first)
    expect(verdict(puhun, 'Minä puhun')).toBe('match')
    expect(checkAnswer(puhun, 'minä puhun', null).verdict).toBe('match')
    // The register of the pronoun is not what the card asks about.
    expect(['mä puhun', 'Mää puhun', 'sä puhun', 'se puhun', 'mä puhu'].map((typed) => checkAnswer(puhun, typed, null).verdict)).toEqual(['match', 'match', 'mismatch', 'mismatch', 'mismatch'])
    expect(verdict(puhun, 'sinä puhun')).toBe('mismatch')
    expect(verdict(puhun, 'minä puhut')).toBe('mismatch')
    expect(verdict(card('talon', 'talo', { SIJAMUOTO: 'omanto', NUMBER: 'singular' }), 'minä talon')).toBe('mismatch')
  })

  it('REQ-010 listed answers work without the analyser', () => {
    const answer = card('ovea', 'ovi', partitive)
    expect(checkAnswer(answer, 'ovea', null).verdict).toBe('match')
    expect(checkAnswer(answer, 'ovia', null)).toMatchObject({ verdict: 'mismatch', matched: null, reason: null })
  })
})

describe('REQ-010 spoken rules', () => {
  const pairs: [string, string][] = [
    ['minä olen', 'mä oon'], ['sinä olet', 'sä oot'], ['olen kotona', 'mä oon kotona'], ['haluan', 'haluun'], ['kauhea', 'kauhee'], ['punainen', 'punanen'],
    ['on tullut', 'on tullu'], ['viisi', 'viis'], ['kaksikymmentä', 'kakskyt'], ['kaksikymmentäviisi', 'kakskytviis'], ['haluatko', 'haluuksä'],
    ['haluatko sinä', 'haluutsä'], ['onko', 'onks'], ['minun kirjani', 'mun kirja'], ['kirjani', 'mun kirja'], ['yhden', 'yhen'],
    ['me menemme', 'me mennään'], ['menemme', 'me mennään'], ['he menevät', 'ne menee'], ['he ovat tulleet', 'ne on tullu'],
    ['emme mene', 'me ei mennä'], ['menen nukkumaan', 'mä meen nukkuun'], ['talossa', 'talos'], ['metsässä', 'mettäs'],
    ['tiedän', 'mä tiiän'], ['en tiedä', 'en mä tiiä'], ['tiedätkö', 'tiiätsä'], ['haluaisin kahvia', 'mä haluisin kahvii'], ['haluaisitko', 'haluisitsä'],
    ['mistä se riippuu', 'mist se riippuu'], ['tarvitsen', 'mä tarviin'], ['sinun ei tarvitse tulla', 'sun ei tarvii tulla'], ['keneltä', 'kelt'], ['et ole', 'et sä oo'], ['voinko maksaa', 'voinks mä maksaa'], ['asutteko', 'asutteks te'], ['en tule', 'mä en tuu'],
  ]
  it.each(pairs)('REQ-010 %s is said %s', (standard, spoken) => {
    expect(verdict(card(standard), spoken, true)).toBe('match')
    expect(explainSpoken(spoken, standard)).not.toBeNull()
  })

  it.each([
    ['ovea', 'ovia'], ['tapaan', 'tavaan'], ['metsää', 'mettä'], ['omenan', 'omena'], ['minä olen', 'sä oot'], ['kuusi', 'kuu'], ['pöydällä', 'poydal'], ['olen', 'sä oon'],
    ['kissa', 'kis'], ['villa', 'vil'], ['en tiedä', 'en sä tiiä'], ['en tiedä', 'et mä tiiä'], ['haluan', 'haluisin'], ['tarvitsen', 'tarviit'], ['missä', 'mist'], ['voinko', 'voinks sä'], ['olenko', 'mä oot'], ['tulen', 'tuu'],
  ])('REQ-010 %s is not %s', (standard, spoken) => {
    expect(verdict(card(standard), spoken, true)).toBe('mismatch')
  })

  it('REQ-011 the basic form of a verb is called that, and not the passive it also looks like', () => {
    const answer = card('leikkaan', 'leikata', { PERSON: '1', NUMBER: 'singular', TENSE: 'present_simple', MOOD: 'indicative' })
    expect(checkAnswer(answer, 'leikata', analyzer).reason).toMatch(/^\*leikata\* is the basic form\. What is asked for is the first person singular present/u)
  })

  it('REQ-011 another word in its basic form is not explained as a form of itself', () => {
    const answer = card('perunoita', 'peruna', { SIJAMUOTO: 'osanto', NUMBER: 'plural' })
    expect(checkAnswer(answer, 'kala', analyzer).reason).toBe('This is another word, *kala*, and not a form of *peruna*.')
    expect(checkAnswer(answer, 'kalan', analyzer).reason).toBe('*kalan* is a form of *kala*, not of *peruna*.')
  })

  it('REQ-010 regional forms are explained but not accepted', () => {
    expect(verdict(card('pöydällä'), 'pöyrällä', true)).toBe('mismatch')
    expect(explainSpoken('pöyrällä', 'pöydällä')).toContain('Häme')
  })

  it('REQ-010 explains a spoken word on its own, and nothing it cannot', () => {
    expect(explainSpoken('mä')).toBe('*mä* is *minä* in speech')
    expect(explainSpoken('kakskyt')).not.toBeNull()
    expect(explainSpoken('blorf')).toBeNull()
    expect(explainSpoken('koira', 'kissa')).toBeNull()
  })

  it('REQ-010 only an answer in the spoken register accepts spoken forms', () => {
    expect(verdict(card('minä olen'), 'mä oon')).toBe('mismatch')
    expect(checkAnswer({ ...card('minä olen'), register: 'standard' }, 'mä oon', analyzer).verdict).toBe('mismatch')
  })
})
