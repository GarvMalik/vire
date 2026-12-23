/**
 * What differs between a typed answer and the closest accepted one, and what kind of mistake that is
 * (REQ-007, architecture.md section 5 step 6). Pure. A kind is named only where it is certain: a wrong
 * name is worse than none, so everything else is `other` with no label.
 */
import type { CardAnswer } from '~/lib/shared/card'
import type { Comparison, ErrorKind, Piece } from '~/lib/shared/remediation'
import type { Analysis, FinnishAnalyzer } from './finnish-analyzer'
import { normalize } from './normalize'
import { spokenChanges } from './spoken'

export const CASES: Record<string, string> = {
  nimento: 'nominative', omanto: 'genitive', osanto: 'partitive', olento: 'essive', tulento: 'translative', kohdanto: 'accusative',
  sisaolento: 'inessive', sisaeronto: 'elative', sisatulento: 'illative', ulkoolento: 'adessive', ulkoeronto: 'ablative', ulkotulento: 'allative',
  vajanto: 'abessive', seuranto: 'comitative', keinonto: 'instructive', kerrontosti: 'adverb in -sti',
}
const PERSONS: Record<string, string> = { '1': 'first person', '2': 'second person', '3': 'third person', '4': 'passive' }
const TENSES: Record<string, string> = { present_simple: 'present', past_imperfective: 'past' }
const MOODS: Record<string, string> = { indicative: 'indicative', conditional: 'conditional', imperative: 'imperative', potential: 'potential' }

type Finding = { kind: ErrorKind; label: string | null }
const OTHER: Finding = { kind: 'other', label: null }

/* Alignment */

type Step = { a: string | null; b: string | null }

/** Edit distance over code points, ignoring case, with one best path. */
function align(typed: string[], expected: string[]): { distance: number; steps: Step[] } {
  const low = (s: string | undefined) => s?.toLowerCase()
  const d: number[][] = Array.from({ length: typed.length + 1 }, (_, i) => Array.from({ length: expected.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  const at = (i: number, j: number) => d[i]?.[j] ?? 0
  const cost = (i: number, j: number) => (low(typed[i - 1]) === low(expected[j - 1]) ? 0 : 1)
  for (let i = 1; i <= typed.length; i++) {
    const row = d[i]
    if (!row) continue
    for (let j = 1; j <= expected.length; j++) row[j] = Math.min(at(i - 1, j) + 1, at(i, j - 1) + 1, at(i - 1, j - 1) + cost(i, j))
  }
  const steps: Step[] = []
  let i = typed.length
  let j = expected.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && at(i, j) === at(i - 1, j - 1) + cost(i, j)) steps.push({ a: typed[--i] ?? '', b: expected[--j] ?? '' })
    else if (i > 0 && at(i, j) === at(i - 1, j) + 1) steps.push({ a: typed[--i] ?? '', b: null })
    else steps.push({ a: null, b: expected[--j] ?? '' })
  }
  return { distance: at(typed.length, expected.length), steps: steps.reverse() }
}

function pieces(chars: { text: string; changed: boolean }[]): Piece[] {
  const out: Piece[] = []
  for (const c of chars) {
    const last = out.at(-1)
    if (last && last.changed === c.changed) last.text += c.text
    else out.push({ ...c })
  }
  return out
}

/** As typed, less what never counts: outer space, doubled spaces and final punctuation. */
const shown = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim().replace(/[\s.,;:!?…]+$/u, '').replace(/[’ʼ]/gu, "'")

const wordsOf = (text: string) => normalize(text).split(' ').map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))

/* Finnish rules */

const VOWELS = 'aeiouyäö'
const isHarmony = (t: string, e: string) => {
  const a = [...t]
  const b = [...e]
  return t !== e && a.length === b.length && a.every((c, i) => c === b[i] || ['aä', 'äa', 'oö', 'öo'].includes(`${c}${b[i]}`))
}
const harmonyLabel = (t: string, e: string) => {
  const b = [...e]
  return [...new Set([...t].flatMap((c, i) => (c === b[i] ? [] : [`${c}→${b[i]}`])))].join(', ')
}

/** Single against double letters and nothing else: the first run that differs. */
function lengthChange(t: string, e: string): { from: string; to: string } | null {
  const runs = (w: string) => w.match(/(.)\1*/gu) ?? []
  const a = runs(t)
  const b = runs(e)
  if (t === e || a.length !== b.length) return null
  let first: { from: string; to: string } | null = null
  for (const [i, from] of a.entries()) {
    const to = b[i] ?? ''
    if (from === to) continue
    if (from[0] !== to[0] || Math.abs(from.length - to.length) !== 1 || Math.max(from.length, to.length) > 2) return null
    first ??= { from, to }
  }
  return first
}

/** Strong grade, weak grade. */
const GRADES: [string, string][] = [
  ['kk', 'k'], ['pp', 'p'], ['tt', 't'], ['nk', 'ng'], ['nt', 'nn'], ['lt', 'll'], ['rt', 'rr'], ['mp', 'mm'], ['p', 'v'], ['t', 'd'], ['k', ''],
]
type GradeSite = { from: string; to: string; strong: string; weak: string; before: string }

/** Every way of reading the difference between two words as one grade against the other. */
function gradeSites(t: string, e: string): GradeSite[] {
  const sites: GradeSite[] = []
  for (const [strong, weak] of GRADES) {
    for (const [from, to] of [[strong, weak], [weak, strong]] as const) {
      for (let p = 1; p < e.length; p++) {
        if (t.slice(0, p) !== e.slice(0, p) || !t.startsWith(from, p) || !e.startsWith(to, p)) continue
        const rest = e.slice(p + to.length)
        // Grades alternate before a vowel.
        if (rest !== t.slice(p + from.length) || !VOWELS.includes(rest[0] ?? ' ')) continue
        sites.push({ from, to, strong, weak, before: e.slice(0, p) })
      }
    }
  }
  return sites
}

/** True when the card's word shows that this is its consonant gradation, and not merely a spelling slip. */
function graded(site: GradeSite, expected: string, lemma: string): boolean {
  // The basic form has its own grade by definition: *kuka* for *kukka* is a matter of length.
  if (expected === lemma || !lemma.startsWith(site.before)) return false
  const has = (grade: string) => {
    if (!lemma.startsWith(grade, site.before.length)) return false
    // *kk* is not a *k*, and the *nk* of *pankki* is not the one that becomes *ng*.
    return grade === '' || lemma[site.before.length + grade.length] !== grade.at(-1)
  }
  // The lemma has the strong grade, or it has the weak one and the form asked for strengthens it.
  return has(site.strong) || (site.to === site.strong && site.weak !== '' && has(site.weak))
}

type Wanted = Record<string, string>
const NAMED = ['SIJAMUOTO', 'NUMBER', 'PERSON', 'TENSE', 'MOOD']

/** "inessive, not elative", from one reading of what was typed against what is asked for. */
function grammarOf(got: Analysis, wanted: Wanted): Finding | null {
  // A bare stem such as *sano* is also what follows *ei*, which the analyser does not report.
  if (got.features.MOOD === 'imperative' && wanted.MOOD !== 'imperative') return null
  const differs = NAMED.filter((n) => got.features[n] !== undefined && wanted[n] !== undefined && got.features[n] !== wanted[n])
  if (differs.length === 0) return null
  const has = (n: string) => differs.includes(n)
  const two = (describe: (f: Wanted) => (string | undefined)[]) => {
    const a = describe(got.features).filter(Boolean).join(' ')
    const b = describe(wanted).filter(Boolean).join(' ')
    return a && b && a !== b ? `${a}, not ${b}` : null
  }
  const make = (kind: ErrorKind, label: string | null) => (label ? { kind, label } : null)
  if (has('SIJAMUOTO')) return make('case', two((f) => [has('NUMBER') ? f.NUMBER : undefined, CASES[f.SIJAMUOTO ?? '']]))
  // Number on a noun is a choice of case ending; on a verb it is the personal ending.
  if (has('PERSON')) return make('ending', two((f) => [PERSONS[f.PERSON ?? ''], has('NUMBER') && f.PERSON !== '4' ? f.NUMBER : undefined]))
  if (has('NUMBER')) return make(wanted.SIJAMUOTO === undefined ? 'ending' : 'case', two((f) => [f.NUMBER]))
  if (has('TENSE')) return make('ending', two((f) => [TENSES[f.TENSE ?? '']]))
  return make('ending', two((f) => [MOODS[f.MOOD ?? '']]))
}

/** Only when every reading of the typed word, against every reading asked for, says the same. */
function grammar(typed: Analysis[], wanted: Wanted[]): Finding | null {
  const found = typed.flatMap((got) => wanted.map((w) => grammarOf(got, w)))
  const [first] = found
  if (!first || found.some((f) => f?.kind !== first.kind || f.label !== first.label)) return null
  return first
}

const ENDINGS = new Set(
  'n t a ä ta tä ssa ssä sta stä lla llä lta ltä lle na nä ksi tta ttä i j in an än en on ön un yn ja jä ia iä it vat vät mme tte isi isin isit ivat ivät nut nyt neet tu ty maan mään'.split(' '),
)

/** The same stem with another ending. */
function otherEnding(t: string, e: string, lemma: string): boolean {
  if (e === lemma) return false
  let shared = 0
  while (shared < t.length && t[shared] === e[shared]) shared++
  const stem = Math.max(3, lemma.length - 2)
  for (let k = shared; k >= stem; k--) {
    const [a, b] = [t.slice(k), e.slice(k)]
    if (a !== b && (a === '' || ENDINGS.has(a)) && (b === '' || ENDINGS.has(b)) && (a !== '' || b !== '')) return true
  }
  return false
}

/* Typing mistakes */

const KEYS = ['qwertyuiopå', 'asdfghjklöä', 'zxcvbnm']
function neighbours(a: string, b: string): boolean {
  const place = (c: string) => KEYS.map((row, y) => [row.indexOf(c), y] as const).find(([x]) => x >= 0)
  const [p, q] = [place(a), place(b)]
  // Rows are offset by half a key: a key touches the one below and below to the left.
  if (!p || !q) return false
  const [dx, dy] = [q[0] - p[0], q[1] - p[1]]
  return dy === 0 ? Math.abs(dx) === 1 : Math.abs(dy) === 1 && (dx === 0 || dx === -dy)
}

/**
 * One or two slips of the fingers: two letters swapped, one missed or added, or a neighbouring key.
 * Apart from a swap, a change in the ending could as well be a mistake in the grammar, so it does not count.
 */
function slips(t: string, e: string, lemma: string | null, tail: number): boolean {
  const most = e.length >= 8 ? 2 : 1
  const stemEnd = e.length - tail
  const walk = (i: number, j: number, left: number): boolean => {
    while (i < t.length && j < e.length && t[i] === e[j]) {
      i++
      j++
    }
    if (i === t.length && j === e.length) return true
    if (left === 0) return false
    if (t[i] === e[j + 1] && t[i + 1] === e[j] && walk(i + 2, j + 2, left - 1)) return true
    if (j >= stemEnd) return false
    const a = t[i] ?? ''
    const b = e[j] ?? ''
    // A letter the basic form has here is a stem that was not changed, not a slip.
    if (a !== '' && lemma?.[j] === a && a !== b) return false
    return (
      (b !== '' && walk(i, j + 1, left - 1)) ||
      (a !== '' && walk(i + 1, j, left - 1)) ||
      (neighbours(a, b) && walk(i + 1, j + 1, left - 1))
    )
  }
  return t !== e && walk(0, 0, most)
}

/* The kinds */

const analyses = (analyzer: FinnishAnalyzer | null, word: string) =>
  analyzer ? [...analyzer.analyse(word), ...analyzer.analyse(word.charAt(0).toUpperCase() + word.slice(1))] : []

/** *kaupossa* for *kaupoissa*: a mistake in the grammar, not in the typing or the register. */
const lostPlural = (t: string, e: string, analyzer: FinnishAnalyzer | null) =>
  [...e].some((c, i) => c === 'i' && VOWELS.includes(e[i - 1] ?? ' ') && e.slice(0, i) + e.slice(i + 1) === t) && analyses(analyzer, e).some((a) => a.features.NUMBER === 'plural')

function register(answer: CardAnswer, typed: string, analyzer: FinnishAnalyzer | null): Finding | null {
  const given = wordsOf(typed).filter((w) => w !== '')
  const single = given.length === 1
  for (const form of answer.accept) {
    if (answer.register === 'spoken') {
      // Standard words only: a misspelling that the rules happen to reach the answer from is not a register.
      if (analyzer && !given.every((w) => analyses(analyzer, w).length > 0)) return null
      if (spokenChanges(typed, form, { regional: false, analyzer })?.some((c) => c.from !== c.to)) return { kind: 'register', label: 'standard form' }
      continue
    }
    // *sano* for *sanoi* is another standard form of the same word, not speech.
    if (single) {
      const lemmas = new Set([answer.lemma, ...analyses(analyzer, normalize(form)).map((a) => a.lemma)])
      if (analyses(analyzer, given[0] ?? '').some((a) => lemmas.has(a.lemma))) return null
      // Speech does not drop the *i* that makes a word plural.
      if (lostPlural(given[0] ?? '', normalize(form), analyzer)) return null
    }
    if (spokenChanges(form, typed, { regional: false, analyzer })?.some((c) => c.from !== c.to)) return { kind: 'register', label: 'spoken form' }
    if (spokenChanges(form, typed, { regional: true, analyzer })?.some((c) => c.from !== c.to)) return { kind: 'register', label: 'regional form' }
  }
  return null
}

function finnishWord(answer: CardAnswer, t: string, e: string, only: boolean, analyzer: FinnishAnalyzer | null): Finding {
  if (isHarmony(t, e)) return { kind: 'harmony', label: harmonyLabel(t, e) }

  const expected = analyses(analyzer, e)
  const lemmas = [...new Set((only && answer.lemma !== null ? [answer.lemma] : expected.map((a) => a.lemma)).map((l) => l.toLowerCase()))]
  const sites = gradeSites(t, e)
  const site = sites.find((s) => lemmas.some((lemma) => graded(s, e, lemma)))
  if (site) return { kind: 'gradation', label: `${site.from || '∅'}→${site.to || '∅'}` }

  const length = lengthChange(t, e)
  // Without the word's basic form, *kk* against *k* could be either, so it gets no name.
  if (length) return sites.length > 0 && lemmas.length === 0 ? OTHER : { kind: 'length', label: `${length.from}→${length.to}` }

  const typed = analyses(analyzer, t)
  const same = typed.filter((a) => lemmas.includes(a.lemma.toLowerCase()))
  if (same.length > 0) {
    const asked =
      only && answer.features && Object.keys(answer.features).length > 0
        ? [answer.features]
        : expected.filter((a) => same.some((s) => s.lemma === a.lemma)).map((a) => a.features)
    const named = grammar(same, asked)
    if (named) return named
    const basic = same.some((a) => a.features.MOOD === 'A-infinitive') && lemmas.includes(t)
    if (basic && asked.length > 0 && asked.every((w) => w.PERSON !== undefined)) return { kind: 'ending', label: 'basic form' }
  }

  // Another word altogether. Its ending says nothing about this one.
  if (typed.length > 0 && same.length === 0) return OTHER
  if (sites.length > 0) return OTHER
  if (lemmas.some((lemma) => otherEnding(t, e, lemma))) return { kind: 'ending', label: null }
  const lemma = lemmas[0] ?? null
  // Without the analyser there is no telling a typing mistake from another word.
  if (analyzer && typed.length === 0 && !lostPlural(t, e, analyzer) && slips(t, e, lemma, 3)) return { kind: 'letters', label: null }
  return OTHER
}

/**
 * Words that carry grammar rather than meaning, so that a wrong one is not called a collocation.
 * *make* and *do* are not among them: choosing between them is one.
 */
const FUNCTION_WORDS = new Set(
  'a an the of to in on at for with by from into onto over under about as than that this these those and or but nor so if is am are was were be been being has have had will would shall should can could may might must not no it its he she they we you i me him her them us my your his their our who which whom whose there here up out off'.split(' '),
)
/** *makes* for *made* is the same word, so not a matter of collocation. */
const startsAlike = (a: string, b: string) => a.length >= 3 && b.length >= 3 && a.slice(0, 3) === b.slice(0, 3)

function english(answer: CardAnswer, typed: string, form: string): Finding {
  const a = wordsOf(typed)
  const b = wordsOf(form)
  if (a.length !== b.length) return OTHER
  const differing = a.flatMap((w, i) => (w === b[i] ? [] : [[w, b[i] ?? ''] as const]))
  const [pair] = differing
  if (!pair || differing.length > 1) return OTHER
  const [t, e] = pair
  // A listed wrong answer is a chosen word, never a slip of the fingers.
  const rejected = answer.reject.some((r) => normalize(r.text) === normalize(typed))
  const { distance } = align([...t], [...e])
  if (!rejected && e.length >= 5 && slips(t, e, null, 2)) return { kind: 'letters', label: null }
  const content = !FUNCTION_WORDS.has(t) && !FUNCTION_WORDS.has(e) && t !== '' && e !== ''
  if (b.length > 1 && content && !startsAlike(t, e) && (rejected || distance > 2)) return { kind: 'collocation', label: `${t}→${e}` }
  return OTHER
}

function classify(answer: CardAnswer, typed: string, form: string, analyzer: FinnishAnalyzer | null): Finding {
  if (normalize(typed) === '') return OTHER
  if (answer.lang !== 'fi') return english(answer, typed, form)

  const spoken = register(answer, typed, analyzer)
  if (spoken) return spoken

  const a = wordsOf(typed)
  const b = wordsOf(form)
  if (a.length !== b.length) return OTHER
  const differing = a.flatMap((w, i) => (w === b[i] ? [] : [[w, b[i] ?? ''] as const]))
  const [pair] = differing
  if (!pair) return OTHER
  if (differing.length === 1) return finnishWord(answer, pair[0], pair[1], a.length === 1, analyzer)
  if (differing.every(([t, e]) => isHarmony(t, e))) return { kind: 'harmony', label: harmonyLabel(pair[0], pair[1]) }
  return OTHER
}

/**
 * `typed` is compared with the accepted form closest to it. `kept` is what was typed in front of the
 * answer and is not a mistake, such as the pronoun in *minä puhun*. Null if the card accepts nothing.
 */
export function compare(answer: CardAnswer, typed: string, analyzer: FinnishAnalyzer | null, kept = ''): Comparison | null {
  const mine = [...shown(typed)]
  let best: { form: string; distance: number; steps: Step[] } | null = null
  for (const form of answer.accept) {
    const aligned = align(mine, [...shown(form)])
    if (!best || aligned.distance < best.distance) best = { form, ...aligned }
  }
  if (!best) return null
  return {
    typed: pieces([
      ...(kept ? [{ text: `${kept} `, changed: false }] : []),
      ...best.steps.flatMap(({ a, b }) => (a === null ? [] : [{ text: a, changed: a.toLowerCase() !== b?.toLowerCase() }])),
    ]),
    expected: pieces(best.steps.flatMap(({ a, b }) => (b === null ? [] : [{ text: b, changed: a?.toLowerCase() !== b.toLowerCase() }]))),
    ...classify(answer, typed, best.form, analyzer),
  }
}
