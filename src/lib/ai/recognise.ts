/** What was pasted, decided on this machine (REQ-009). The user can change the answer. */
import type { FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import type { Track } from '~/lib/shared/card'
import type { CaptureKind, AnalysisPrefill } from '~/lib/shared/capture'

export type Recognised = { kind: CaptureKind; track: Track; lemmas: string[]; analysis: AnalysisPrefill | null }

const CLASS_NAMES: Record<string, string> = {
  nimisana: 'noun',
  teonsana: 'verb',
  laatusana: 'adjective',
  seikkasana: 'adverb',
  asemosana: 'pronoun',
  lukusana: 'numeral',
  suhdesana: 'adposition',
  sidesana: 'conjunction',
  huudahdussana: 'interjection',
  nimisana_laatusana: 'noun or adjective',
  paikannimi: 'place name',
  etunimi: 'given name',
  sukunimi: 'surname',
}

const CASE_NAMES: Record<string, string> = {
  nimento: 'nominative',
  omanto: 'genitive',
  osanto: 'partitive',
  sisaolento: 'inessive',
  sisaeronto: 'elative',
  sisatulento: 'illative',
  ulkoolento: 'adessive',
  ulkoeronto: 'ablative',
  ulkotulento: 'allative',
  olento: 'essive',
  tulento: 'translative',
  vajanto: 'abessive',
  seuranto: 'comitative',
  keinonto: 'instructive',
  kohdanto: 'accusative',
}

/** Extracts offline BASEFORM, CLASS, and SIJAMUOTO pre-fill for Finnish input (R8.4.3). */
export function analysePrefill(text: string, analyzer: FinnishAnalyzer | null): AnalysisPrefill | null {
  if (!analyzer) return null
  const words = wordsIn(text)
  if (words.length === 0 || words.length > 4) return null
  const primary = words.length === 1 ? words[0] : words.find((w) => analyzer.analyse(w).length > 0)
  if (!primary) return null
  const analyses = analyzer.analyse(primary)
  const best = analyses[0]
  if (!best) return null
  const rawClass = best.features.CLASS
  const rawCase = best.features.SIJAMUOTO
  const pos = rawClass ? (CLASS_NAMES[rawClass] ?? rawClass) : null
  const caseName = rawCase && rawCase !== 'nimento' ? (CASE_NAMES[rawCase] ?? rawCase) : null
  const tense = best.features.TENSE === 'past_imperfective' ? 'past' : null
  const form = [caseName, tense].filter(Boolean).join(', ') || null
  return {
    lemma: words.length === 1 ? best.lemma : null,
    pos,
    form,
    compound: best.compound,
  }
}

export const isLink = (text: string) => /^(?:https?:\/\/|www\.)\S+$/iu.test(text.trim())
export const linkUrl = (text: string) => (/^www\./iu.test(text.trim()) ? `https://${text.trim()}` : text.trim())

/** Words with their hyphens and apostrophes. */
export const wordsIn = (text: string) => text.normalize('NFC').match(/\p{L}+(?:[-'’:]\p{L}+)*/gu) ?? []

/** Common English words that are not also common Finnish ones. */
const ENGLISH = new Set('the a an of to is are was were be been and or that this these those with for from not no it its as at by in but if so than then there their they we you she his her has have had do does did will would can could should may might must which who what when where why how between about into over under'.split(' '))
const GRAMMAR = /\b(?:partitive|genitive|accusative|nominative|inessive|elative|illative|adessive|ablative|allative|essive|translative|infinitives?|participles?|rections?|gradation|vowel harmony|verb types?|total object|partial object|grammar|tense|conjugation|clitics?|possessive suffix(?:es)?|passive voice|the passive|conditional mood|imperative mood)\b|^(?:difference between|when (?:to|do)|how (?:to|do)|why)\b/iu

export function isFinnish(text: string, analyzer: FinnishAnalyzer | null): boolean {
  const words = wordsIn(text).slice(0, 200)
  if (words.length === 0) return false
  const english = words.filter((w) => ENGLISH.has(w.toLowerCase())).length
  if (!analyzer) return english === 0 && /[äö]/iu.test(text)
  const known = words.filter((w) => analyzer.analyse(w).length > 0 || /[äö]/iu.test(w)).length
  return known / words.length >= 0.6 && known > english
}

export function lemmasOf(text: string, analyzer: FinnishAnalyzer | null): string[] {
  if (!analyzer) return []
  return [...new Set(wordsIn(text).slice(0, 100).flatMap((w) => analyzer.analyse(w).map((a) => a.lemma)))].slice(0, 100)
}

export function recognise(text: string, analyzer: FinnishAnalyzer | null, chosen: CaptureKind | null): Recognised {
  const kind = chosen ?? guess(text, analyzer)
  const track: Track = kind === 'en-item' || (kind === 'link' && !/\.fi(?:[/:?]|$)/iu.test(text.trim())) ? 'en' : 'fi'
  const isFi = kind === 'fi-word' || kind === 'fi-text'
  return {
    kind,
    track,
    lemmas: isFi ? lemmasOf(text, analyzer) : [],
    analysis: isFi ? analysePrefill(text, analyzer) : null,
  }
}

function guess(text: string, analyzer: FinnishAnalyzer | null): CaptureKind {
  if (isLink(text)) return 'link'
  const count = wordsIn(text).length
  if (GRAMMAR.test(text) && count <= 20) return 'concept'
  if (!isFinnish(text, analyzer)) return 'en-item'
  return count === 1 ? 'fi-word' : 'fi-text'
}
