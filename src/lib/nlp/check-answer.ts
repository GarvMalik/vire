/** Answer checking, in the order of architecture.md section 5 (REQ-010). */
import type { CardAnswer } from '~/lib/shared/card'
import type { AnswerCheck } from '~/lib/shared/study'
import { CASES, compare } from './compare'
import type { Analysis, FinnishAnalyzer } from './finnish-analyzer'
import { checkListed, normalize } from './normalize'
import { isSentence, sameSentence, sentenceWords } from './sentence'
import { spokenChanges } from './spoken'

/** Markers that change what a form means, so an answer may not add one the card does not ask for. */
const EXTRA: Record<string, (value: string) => boolean> = {
  POSSESSIVE: () => true,
  KYSYMYSLIITE: () => true,
  FOCUS: () => true,
  CLITIC: () => true,
  PARTICIPLE: () => true,
  COMPARISON: (value) => value !== 'positive',
  MOOD: (value) => value !== 'indicative',
}

function fits(analysis: Analysis, lemma: string, features: Record<string, string>): boolean {
  return (
    analysis.lemma === lemma &&
    Object.entries(features).every(([name, value]) => analysis.features[name] === value) &&
    Object.entries(analysis.features).every(([name, value]) => name in features || !EXTRA[name]?.(value))
  )
}

const PEOPLE: Record<string, string> = { '1': 'first person', '2': 'second person', '3': 'third person', '4': 'passive' }
const TENSES: Record<string, string> = { present_simple: 'present', past_imperfective: 'past' }
const MOODS: Record<string, string> = { conditional: 'conditional', imperative: 'imperative', potential: 'potential', 'A-infinitive': 'A infinitive', 'E-infinitive': 'E infinitive', 'MA-infinitive': 'MA infinitive' }

/** "plural partitive", "first person singular present". */
function describe(f: Record<string, string>): string {
  // *mene* in *en mene*: the card gives no person, and the analyser would call it an imperative.
  if (f.NEGATIVE === 'both' && f.PERSON === undefined && (f.MOOD === undefined || f.MOOD === 'conditional')) return `${f.MOOD ? 'conditional ' : ''}form that follows the negative verb`
  const person = f.PERSON === undefined ? undefined : PEOPLE[f.PERSON]
  return [person, f.PERSON === '4' ? undefined : f.NUMBER, CASES[f.SIJAMUOTO ?? ''], TENSES[f.TENSE ?? ''], MOODS[f.MOOD ?? '']].filter(Boolean).join(' ')
}

/** Says which other form was typed, when the analyser knows it. */
function explain(typed: Analysis[], lemma: string, features: Record<string, string>, given: string): string | null {
  const wanted = describe(features)
  // *leikata* is also what follows *ei* in the passive, which is not what anyone who types it means.
  const basic = typed.find((a) => a.lemma === lemma && a.features.MOOD === 'A-infinitive' && given === lemma)
  if (basic && wanted) return `*${given}* is the basic form. What is asked for is the ${wanted}.`
  const same = typed.find((a) => a.lemma === lemma)
  if (same) {
    const got = describe(same.features)
    if (got && wanted && got !== wanted) return `*${given}* is the ${got} of *${lemma}*. What is asked for is the ${wanted}.`
    return `*${given}* is a form of *${lemma}*, but not the one asked for.`
  }
  const other = typed[0]
  if (other?.lemma === given) return `This is another word, *${given}*, and not a form of *${lemma}*.`
  return other ? `*${given}* is a form of *${other.lemma}*, not of *${lemma}*.` : null
}

/** Not *se* and *ne*: a card for the third person has its subject in the sentence, or, like *tänään sataa*, has none. */
const PRONOUNS: Record<string, string[]> = {
  '1 singular': ['minä', 'mä', 'mää'], '2 singular': ['sinä', 'sä', 'sää'], '3 singular': ['hän'],
  '1 plural': ['me'], '2 plural': ['te'], '3 plural': ['he'],
}

/** *minä puhun* where *puhun* is asked for: the pronoun that belongs to the form is not a mistake, and nor is the spoken one, *mä puhun*. */
function withoutPronoun(answer: CardAnswer, typed: string): string {
  const pronouns = PRONOUNS[`${answer.features?.PERSON} ${answer.features?.NUMBER}`]
  const [first = '', ...rest] = typed.trim().split(/\s+/u)
  return rest.length > 0 && pronouns?.includes(normalize(first)) ? rest.join(' ') : typed
}

type Verdict = Omit<AnswerCheck, 'comparison'>

export function checkAnswer(answer: CardAnswer, typed: string, analyzer: FinnishAnalyzer | null): AnswerCheck {
  const bare = answer.lang === 'fi' ? withoutPronoun(answer, typed) : typed
  const stripped = bare !== typed && checkListed(answer, typed).verdict !== 'match'
  const given = stripped ? bare : typed
  const verdict = checkForm(answer, given, analyzer)
  const pronoun = stripped ? (typed.trim().split(/\s+/u)[0] ?? '') : ''
  return { ...verdict, comparison: verdict.verdict === 'match' ? null : compare(answer, given, analyzer, pronoun) }
}

function checkForm(answer: CardAnswer, typed: string, analyzer: FinnishAnalyzer | null): Verdict {
  const listed = checkListed(answer, typed)
  const rejected = answer.reject.some((entry) => normalize(entry.text) === normalize(typed))
  if (listed.verdict === 'match' || rejected || answer.lang !== 'fi') return listed

  if (isSentence(answer)) {
    const said = sentenceWords(typed).join(' ')
    // A rejected form wins, however it is punctuated.
    const no = answer.reject.find((entry) => sentenceWords(entry.text).join(' ') === said)
    if (no) return { verdict: 'mismatch', matched: null, reason: no.reason }
    const matched = answer.accept.find((form) => sameSentence(answer, form, typed, analyzer))
    // The rules below are for one word: on a sentence they would add pronouns to anything.
    return matched === undefined ? listed : { verdict: 'match', matched, reason: null }
  }

  if (answer.register === 'spoken') {
    const matched = answer.accept.find((form) => spokenChanges(form, typed, { regional: false, analyzer, siblings: true }) !== null)
    if (matched !== undefined) return { verdict: 'match', matched, reason: null }
    // The standard form of the answer is the other register, however well the analyser knows it.
    if (answer.accept.some((form) => spokenChanges(typed, form, { regional: false, analyzer }) !== null)) return listed
  }

  const { lemma, features } = answer
  const given = typed.normalize('NFC').trim().replace(/[\s.,;:!?…]+$/u, '')
  if (!analyzer || lemma === null || !features || Object.keys(features).length === 0 || /\s/u.test(given)) return listed

  // Case is ignored, but the analyser knows names only with their capital.
  const lower = given.toLowerCase()
  const found = [...analyzer.analyse(lower), ...analyzer.analyse(lower.charAt(0).toUpperCase() + lower.slice(1))]
  // The analyser never overrules the dots: ä and a are different letters.
  if (listed.reason !== null) return listed
  if (found.some((a) => fits(a, lemma, features))) return { verdict: 'match', matched: lower, reason: null }
  return { ...listed, reason: explain(found, lemma, features, lower) }
}
