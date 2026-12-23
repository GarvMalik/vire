/**
 * Whole-sentence answers (REQ-010). Inner punctuation is not what is tested, and a subject pronoun that
 * the verb already shows may be kept or left out. Rules, not lists: when in doubt the answer stays a
 * mismatch, since the user can say that it was right. Pure.
 */
import type { CardAnswer } from '~/lib/shared/card'
import type { Analysis, FinnishAnalyzer } from './finnish-analyzer'
import { normalize } from './normalize'
import { spokenChanges } from './spoken'

/** The words alone. Commas, stops, quotes and dashes go, and *CV:n* or *linja-auto* stay whole. */
export const sentenceWords = (text: string): string[] =>
  normalize(text)
    .split(/(?:[\s,;!?…"“”()«»–—]|\.(?=\s|$)|:(?=\s|$)|(?<=^|\s)-(?=\s|$))+/u)
    .filter((w) => w !== '')

type Person = { person: string; number: string; spoken: boolean }
const STANDARD: Record<string, Person> = {
  minä: { person: '1', number: 'singular', spoken: false },
  sinä: { person: '2', number: 'singular', spoken: false },
  me: { person: '1', number: 'plural', spoken: false },
  te: { person: '2', number: 'plural', spoken: false },
}
/** Speech drops only these two. Never *me*, whose passive verb shows no person, nor a third person. */
const SPOKEN: Record<string, Person> = {
  mä: { person: '1', number: 'singular', spoken: true },
  mää: { person: '1', number: 'singular', spoken: true },
  sä: { person: '2', number: 'singular', spoken: true },
  sää: { person: '2', number: 'singular', spoken: true },
}

const isVerb = (a: Analysis) => a.features.CLASS === 'teonsana' || a.features.CLASS === 'kieltosana'
const finite = (a: Analysis) => isVerb(a) && a.features.MOOD !== 'imperative'
/** A negative or question verb, after which the subject can stand. */
const leads = (a: Analysis) => isVerb(a) && (a.features.CLASS === 'kieltosana' || a.features.KYSYMYSLIITE === 'true')

/** *oon*, *tarviin*, *ottasin*: endings of spoken verbs, which the analyser does not know. Not *mun* or *mäkin*. */
const SPOKEN_ENDING: Record<string, RegExp> = {
  '1': /(?:aa|ee|ii|oo|uu|yy|ää|öö|[ai]si)n$/u,
  '2': /(?:(?:aa|ee|ii|oo|uu|yy|ää|öö|[ai]si)t|t(?:ko|kö))$/u,
}

/** True for a negative or question verb, also a spoken one such as *haluutko*, which the analyser does not know. */
function leadsOn(word: string, analyzer: FinnishAnalyzer): boolean {
  const readings = analyzer.analyse(word)
  return readings.length === 0 ? /t(?:ko|kö)$/u.test(word) : readings.some(leads)
}

function shows(word: string, who: Person, analyzer: FinnishAnalyzer): boolean {
  const readings = analyzer.analyse(word)
  const verbs = readings.filter(finite)
  if (verbs.length > 0) return verbs.some((a) => a.features.PERSON === who.person && a.features.NUMBER === who.number)
  if (!who.spoken) return false
  // *haluun* is also read as the genitive of *halu*.
  if (word === 'haluun') return who.person === '1'
  return readings.length === 0 && (SPOKEN_ENDING[who.person]?.test(word) ?? false)
}

/** The sentence without the subject pronouns that its verbs make unnecessary. */
function bare(words: string[], speech: boolean, question: boolean, analyzer: FinnishAnalyzer): string[] {
  const pronouns = speech ? SPOKEN : STANDARD
  /** Verbs that already have their pronoun taken off: a second one is not a variant. */
  const used = new Set<number>()
  return words.filter((word, i) => {
    const who = Object.hasOwn(pronouns, word) ? pronouns[word] : undefined
    // Speech leaves out *sä* in questions only.
    if (!who || (who.spoken && who.person === '2' && !question)) return true
    const before = words[i - 1]
    // Behind a negative or question verb it is that verb that has to agree, and in front, the next one.
    const behind =
      before !== undefined &&
      (leadsOn(before, analyzer) || (who.spoken && who.person === '2' && shows(before, who, analyzer)))
    const at = behind ? i - 1 : i + 1
    const verb = words[at]
    if (verb === undefined || used.has(at) || !shows(verb, who, analyzer)) return true
    used.add(at)
    return false
  })
}

/** Only answers that are sentences, on cards that say which register they ask for. */
export const isSentence = (answer: CardAnswer): boolean =>
  answer.lang === 'fi' && answer.register !== undefined && answer.accept.some((form) => sentenceWords(form).length > 1)

/** The spoken rules, which may stand one spoken form for another and add the pronoun speech says. */
function said(wanted: string[], given: string[], analyzer: FinnishAnalyzer | null): boolean {
  const changes = spokenChanges(wanted.join(' '), given.join(' '), { regional: false, analyzer, siblings: true })
  if (!changes) return false
  // A pronoun put in by those rules must stand beside a verb it fits: not *mä mun*, not *mä mäkin*.
  const words = changes.flatMap(({ from, to }) => to.split(' ').map((word) => ({ word, from, added: to.includes(' ') && Object.hasOwn(SPOKEN, word) })))
  return words.every(({ word, added }, i) => {
    const who = SPOKEN[word]
    if (!added || !who || !analyzer) return true
    return [words[i - 1], words[i + 1]].some((next) => next !== undefined && (shows(next.from, who, analyzer) || shows(next.word, who, analyzer)))
  })
}

/** Whether `typed` says the accepted sentence `form`. */
export function sameSentence(answer: CardAnswer, form: string, typed: string, analyzer: FinnishAnalyzer | null): boolean {
  const speech = answer.register === 'spoken'
  const wanted = sentenceWords(form)
  const given = sentenceWords(typed)
  const same = (a: string[], b: string[]) => a.join(' ') === b.join(' ') || (speech && said(a, b, analyzer))
  if (same(wanted, given)) return true
  if (!analyzer) return false
  const question = form.includes('?')
  return same(bare(wanted, speech, question, analyzer), bare(given, speech, question, analyzer))
}
