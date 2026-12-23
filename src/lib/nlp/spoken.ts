/**
 * How a standard form is said (puhekieli, curriculum item 7). Speech is a register, never an error.
 * The rules answer one question: is this spoken word a way of saying that standard word? They are used
 * to accept a spoken answer where the card asks for speech, and to explain spoken forms to the content
 * check. Changes that Voikko's forms are needed for (me + passive, ne + singular) use the analyser.
 */
import { currentAnalyzer, type Analysis, type FinnishAnalyzer } from './finnish-analyzer'
import { normalize } from './normalize'

/** `regional`: Tampere and Häme forms, for recognition only. They explain, and never accept an answer. */
type Rule = { why: string; regional?: boolean; apply: (word: string) => string[] }

const TABLE = new Map<string, string[]>(
  Object.entries({
    minä: 'mä mää', minun: 'mun', minut: 'mut', minua: 'mua', minulla: 'mulla mul', minulle: 'mulle', minulta: 'multa', minusta: 'musta', minuun: 'muhun', minussa: 'mussa',
    sinä: 'sä sää', sinun: 'sun', sinut: 'sut', sinua: 'sua', sinulla: 'sulla sul', sinulle: 'sulle', sinulta: 'sulta', sinusta: 'susta', sinuun: 'suhun', sinussa: 'sussa',
    hän: 'se', hänen: 'sen', hänet: 'sen', häntä: 'sitä', hänellä: 'sillä', hänelle: 'sille', häneltä: 'siltä', hänestä: 'siitä', häneen: 'siihen',
    he: 'ne', heidän: 'niiden niitten', heidät: 'ne', heitä: 'niitä', heillä: 'niillä', heille: 'niille', heiltä: 'niiltä',
    tämä: 'tää', tuo: 'toi', nämä: 'nää', nuo: 'noi', tämän: 'tän', tuon: 'ton', tuota: 'tota', tähän: 'tähä', tuohon: 'tohon', tuossa: 'tossa tos', tuolla: 'tuol', tuosta: 'tosta tost', tuolta: 'tolta', tässä: 'täs', täällä: 'tääl', siellä: 'siel', sieltä: 'sielt',
    olen: 'oon', olet: 'oot', olemme: 'ollaan', ovat: 'on', eivät: 'ei', emme: 'ei',
    // Too short for the rule about case endings, which would also cut *kissa* and *villa*.
    missä: 'mis', mistä: 'mist', siinä: 'siin', siitä: 'siit', tästä: 'täst', niistä: 'niist', näistä: 'näist', jossa: 'jos', josta: 'jost',
    kenellä: 'kellä kel', kenelle: 'kelle', keneltä: 'keltä kelt', kenelläkään: 'kellään kelläkään', kenellekään: 'kellekään',
    tarvitsen: 'tarviin tarvin', tarvitset: 'tarviit', tarvitsee: 'tarvii', tarvitse: 'tarvii tarvi',
    ole: 'oo', tule: 'tuu', mene: 'mee', pane: 'paa',
    menen: 'meen', menet: 'meet', tulen: 'tuun', tulet: 'tuut', panen: 'paan', panet: 'paat',
    mutta: 'mut', koska: 'ku', miksi: 'miks', sitten: 'sit sitte', että: 'et', niin: 'nii', kuin: 'ku', kun: 'ku', vain: 'vaa vaan', nyt: 'ny', kanssa: 'kaa kans', kyllä: 'kyl', vielä: 'viel', tuolloin: 'tollon', minkälainen: 'millanen', millainen: 'millanen',
    seitsemän: 'seittemän', kahdeksan: 'kaheksan', yhdeksän: 'yheksän',
    kaksikymmentä: 'kakskyt', kolmekymmentä: 'kolkyt', neljäkymmentä: 'nelkyt', viisikymmentä: 'viiskyt', kuusikymmentä: 'kuuskyt', seitsemänkymmentä: 'seitkyt', kahdeksankymmentä: 'kasikyt', yhdeksänkymmentä: 'ysikyt',
    roskakori: 'roskis', jälkiruoka: 'jälkkäri', jalkapallo: 'futis', koripallo: 'koris',
  }).map(([standard, spoken]) => [standard, spoken.split(' ')]),
)

const VOWELS = 'aeiouyäö'
/** Where the first syllable's vowels end. Reductions happen after it. */
const afterFirstVowels = (word: string) => /^[^aeiouyäö]*[aeiouyäö]+/u.exec(word)?.[0].length ?? word.length

/** Every way of replacing one match at or after `from`. */
function each(word: string, pattern: RegExp, replace: (m: RegExpExecArray) => string, from = 0): string[] {
  return [...word.matchAll(pattern)].filter((m) => m.index >= from).map((m) => word.slice(0, m.index) + replace(m) + word.slice(m.index + m[0].length))
}

const LONG: Record<string, string> = { oa: 'oo', öä: 'öö', ea: 'ee', eä: 'ee', ia: 'ii', iä: 'ii', ua: 'uu', yä: 'yy' }

const RULES: Rule[] = [
  { why: 'a common spoken word', apply: (w) => TABLE.get(w) ?? [] },
  { why: 'oa, ea, ia and ua become a long vowel', apply: (w) => each(w, /oa|öä|ea|eä|ia|iä|ua|yä/gu, (m) => LONG[m[0]] ?? m[0], afterFirstVowels(w)) },
  { why: 'tiedän is said tiiän', apply: (w) => each(w, /^tied(?=ä)/gu, () => 'tii') },
  { why: 'the a before the conditional drops', apply: (w) => each(w, /(?<=u)a(?=isi)/gu, () => '') },
  { why: 'the i of a diphthong drops outside the first syllable', apply: (w) => each(w, /([aeouyäö])i/gu, (m) => m[1] ?? '', afterFirstVowels(w)) },
  { why: 'the final t of the past participle drops', apply: (w) => each(w, /(?<=[nlrs][uy])t$/gu, () => '') },
  { why: 'the plural past participle is said in the singular', apply: (w) => each(w, /(?<=[nlrs])eet$/gu, () => (/[aou]/u.test(w) ? 'u' : 'y')) },
  { why: 'the final i after s drops', apply: (w) => each(w, /(?<=[^s].s|ks)i$/gu, () => '') },
  { why: 'the final vowel of a case ending drops', apply: (w) => (w.length > 5 ? each(w, /(?<=ss|st|ll|lt)[aä]$/gu, () => '').map((v) => v.replace(/(ss|ll)$/u, (e) => e.charAt(0))) : []) },
  { why: 'ts becomes tt', apply: (w) => each(w, /ts/gu, () => 'tt') },
  { why: 'the d drops', apply: (w) => each(w, new RegExp(`(?<=[${VOWELS}h])d(?=[${VOWELS}])`, 'gu'), () => '') },
  { why: 'd is said as r around Tampere and Häme', regional: true, apply: (w) => each(w, new RegExp(`(?<=[${VOWELS}h])d(?=[${VOWELS}])`, 'gu'), () => 'r') },
  {
    why: 'the -maan form is shortened',
    apply: (w) => {
      const m = /^(.*[^aeiouyäö])([ouyöe])m(?:aan|ään)$/u.exec(w)
      const stem = m ? `${m[1]}${m[2]}${m[2]}` : ''
      return m ? [stem, `${stem}n`] : []
    },
  },
]

const PRONOUN_AFTER = /^(?:sinä|sä|sää)$/u

/** The ways the rules say one standard word, each with why. The word itself is included. */
function variants(word: string, regional: boolean): Map<string, string[]> {
  const found = new Map<string, string[]>([[word, []]])
  let edge = [word]
  // Three changes in one word is as far as real speech goes: haluan → haluu, tuollainen → tollanen.
  for (let round = 0; round < 3; round++) {
    const next: string[] = []
    for (const from of edge) {
      for (const rule of RULES) {
        if (rule.regional && !regional) continue
        for (const to of rule.apply(from)) {
          if (found.has(to)) continue
          found.set(to, [...(found.get(from) ?? []), rule.why])
          next.push(to)
        }
      }
    }
    edge = next
  }
  // Questions: onko → onks, haluatko → haluutko, haluuksä, haluutsä.
  const question = /^(.{2,})(ko|kö)$/u.exec(word)
  if (question) {
    const [, verb = '', ko = ''] = question
    for (const [stem, why] of variants(verb, regional)) {
      found.set(`${stem}${ko}`, why)
      found.set(`${stem}ks`, [...why, '-ko and -kö shorten to -ks'])
      if (stem.endsWith('t')) {
        // haluut → haluuksä, haluutsä
        for (const merged of [`${stem.slice(0, -1)}ksä`, `${stem}sä`]) {
          found.set(merged, [...why, 'the question ending and *sinä* run together'])
        }
      }
    }
  }
  // Compound numbers: kaksikymmentäviisi → kakskytviis.
  const number = /^(.+kymmentä)(.+)$/u.exec(word)
  if (number) {
    for (const [tens] of variants(number[1] ?? '', regional)) {
      for (const [ones] of variants(number[2] ?? '', regional)) found.set(`${tens}${ones}`, ['spoken numbers'])
    }
  }
  return found
}

const sameTime = (a: Analysis, b: Analysis) => a.features.TENSE === b.features.TENSE && a.features.MOOD === b.features.MOOD

/** Changes that need another form of the same verb, which only the analyser can confirm. */
function byAnalysis(standard: string, spoken: string, analyzer: FinnishAnalyzer, previous: string): string[] | null {
  // mentäis, haluttais: the passive conditional without its ending.
  const to = [...analyzer.analyse(spoken), ...(/(?:ais|äis)$/u.test(spoken) ? analyzer.analyse(`${spoken}iin`) : [])]
  for (const a of analyzer.analyse(standard)) {
    for (const b of to) {
      if (a.lemma !== b.lemma || a.features.CLASS !== 'teonsana' || b.features.CLASS !== 'teonsana') continue
      const passive = b.features.PERSON === '4' && b.features.MOOD !== 'A-infinitive'
      if (passive && a.features.PERSON === '1' && a.features.NUMBER === 'plural' && sameTime(a, b)) return ['*me* takes the passive']
      // emme mene → me ei mennä
      if (passive && previous === 'emme' && b.features.NEGATIVE !== 'false') return ['*me* takes the passive']
      if (a.features.PERSON === '3' && a.features.NUMBER === 'plural' && b.features.PERSON === '3' && b.features.NUMBER === 'singular' && sameTime(a, b)) {
        return ['*ne* takes the singular verb']
      }
    }
  }
  return null
}

/** kirjani → kirja, käteni → käsi. Only beside the pronoun that says whose it is. */
function disowned(standard: string, spoken: string, suffix: RegExp, analyzer: FinnishAnalyzer | null): boolean {
  if (!suffix.test(standard) || standard === spoken) return false
  if (standard.replace(suffix, '') === spoken) return true
  const to = analyzer?.analyse(spoken) ?? []
  return (analyzer?.analyse(standard) ?? []).some(
    (a) => a.features.POSSESSIVE !== undefined && to.some((b) => b.lemma === a.lemma && b.features.POSSESSIVE === undefined && b.features.SIJAMUOTO === a.features.SIJAMUOTO),
  )
}

type Change = { from: string; to: string; why: string[] }

/** *mä* and *mää*: two ways of saying the same standard word. */
const siblings = (a: string, b: string) => [...TABLE.values()].some((said) => said.includes(a) && said.includes(b))

function word(standard: string, spoken: string, regional: boolean, analyzer: FinnishAnalyzer | null, previous = ''): Change | null {
  if (standard === spoken) return { from: standard, to: spoken, why: [] }
  const why = variants(standard, regional).get(spoken) ?? (analyzer ? byAnalysis(standard, spoken, analyzer, previous) : null)
  return why ? { from: standard, to: spoken, why } : null
}

/** The verb ending that lets speech add the pronoun: oon → mä oon, menemme → me mennään. */
const ADDED: Record<string, RegExp> = { mä: /n$/u, mää: /n$/u, sä: /[td](?:ko|kö)?$/u, sää: /[td](?:ko|kö)?$/u, me: /mme$/u, ne: /(?:vat|vät)$/u }
/** en mä tiiä, voinks mä: after the negative verb and in questions, speech puts the pronoun behind the verb. */
const BEHIND: Record<string, RegExp> = { mä: /^en$|nk[oö]$/u, mää: /^en$|nk[oö]$/u, sä: /^et$|[^t]tk[oö]$/u, sää: /^et$|[^t]tk[oö]$/u, te: /^ette$|ttek[oö]$/u, ne: /^eivät$|v[aä]tk[oö]$/u }
/** kirjani → mun kirja */
const OWNER: Record<string, RegExp> = { mun: /ni$/u, sun: /si$/u, meiän: /mme$/u, meijän: /mme$/u, meidän: /mme$/u, teiän: /nne$/u, teijän: /nne$/u, teidän: /nne$/u }
const OWNED_BY = /^(?:minun|sinun|meidän|teidän|mun|sun)$/u

const words = (text: string) => normalize(text).split(' ').map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter((w) => w !== '')

/** Pairs the two phrases word by word. Null if the rules cannot get from one to the other. */
export function spokenChanges(
  standard: string,
  spoken: string,
  /** `siblings`: `standard` may itself be speech, so one spoken form also stands for another. */
  options: { regional: boolean; analyzer: FinnishAnalyzer | null; siblings?: boolean },
): Change[] | null {
  const a = words(standard)
  const b = words(spoken)
  if (a.length === 0 || b.length === 0 || a.length > 40 || b.length > 60) return null
  const seen = new Map<string, Change[] | null>()

  function from(i: number, j: number): Change[] | null {
    if (i === a.length && j === b.length) return []
    if (i >= a.length || j >= b.length) return null
    const key = `${i},${j}`
    const known = seen.get(key)
    if (known !== undefined) return known
    const std = a[i] ?? ''
    const said = b[j] ?? ''

    const tries: (() => [Change, number, number] | null)[] = [
      () => {
        const change = word(std, said, options.regional, options.analyzer, a[i - 1])
        if (change) return [change, 1, 1]
        return options.siblings && siblings(std, said) ? [{ from: std, to: said, why: ['another spoken form'] }, 1, 1] : null
      },
      // haluatko sinä → haluuksä
      () => {
        const change = PRONOUN_AFTER.test(a[i + 1] ?? '') && /k[oö]$/u.test(std) && /s[aä]$/u.test(said) ? word(std, said, options.regional, options.analyzer) : null
        return change && [change, 2, 1]
      },
      // A pronoun that standard Finnish leaves to the verb ending.
      () => {
        const next = b[j + 1]
        if (next === undefined || !ADDED[said]?.test(std)) return null
        const change = word(std, next, options.regional, options.analyzer)
        return change && [{ ...change, to: `${said} ${next}`, why: [...change.why, 'speech says the pronoun'] }, 1, 2]
      },
      () => {
        const next = b[j + 1]
        if (next === undefined || !BEHIND[next]?.test(std)) return null
        const change = word(std, said, options.regional, options.analyzer)
        return change && [{ ...change, to: `${said} ${next}`, why: [...change.why, 'speech says the pronoun'] }, 1, 2]
      },
      // kirjani → mun kirja
      () => {
        const next = b[j + 1]
        const suffix = OWNER[said]
        const owned = next !== undefined && suffix !== undefined && disowned(std, next, suffix, options.analyzer)
        return owned ? [{ from: std, to: `${said} ${next}`, why: ['the possessive suffix is left out'] }, 1, 2] : null
      },
      // minun kirjani → mun kirja
      () => {
        const owned = OWNED_BY.test(a[i - 1] ?? '') && disowned(std, said, /(?:ni|si|mme|nne)$/u, options.analyzer)
        return owned ? [{ from: std, to: said, why: ['the possessive suffix is left out'] }, 1, 1] : null
      },
    ]

    let result: Change[] | null = null
    for (const attempt of tries) {
      const step = attempt()
      if (!step) continue
      const rest = from(i + step[1], j + step[2])
      if (rest) {
        result = [step[0], ...rest]
        break
      }
    }
    seen.set(key, result)
    return result
  }
  return from(0, 0)
}

/** Spoken words that can be explained with no standard form beside them. */
function alone(spoken: string): string | null {
  const said = words(spoken)
  const reasons = said.flatMap((w) => {
    const standard = [...TABLE].find(([from, to]) => from !== w && to.includes(w))?.[0]
    if (standard) return [`*${w}* is *${standard}* in speech`]
    if (/(?:ks|ksä|ksää|tsä)$/u.test(w) && !/(?:yks|kaks)$/u.test(w)) return [`*${w}* is a spoken question, short for -ko or -kö`]
    if (/kyt/u.test(w)) return [`*${w}* is a spoken number`]
    return []
  })
  return reasons.length > 0 ? reasons.join('. ') : null
}

/**
 * Why `spoken` is a spoken (or regional) way of saying `standard`, in words that may hold `*form*`
 * marks, or null if no rule explains it. Changes of verb form need the analyser to be loaded.
 */
export function explainSpoken(spoken: string, standard?: string, analyzer: FinnishAnalyzer | null = currentAnalyzer() ?? null): string | null {
  if (standard === undefined) return alone(spoken)
  const changes = spokenChanges(standard, spoken, { regional: true, analyzer })
  if (!changes) return null
  const reasons = changes.filter((c) => c.from !== c.to).map((c) => `*${c.from}* → *${c.to}*: ${[...new Set(c.why)].join(', ')}`)
  return reasons.length > 0 ? reasons.join('. ') : 'Speech does not differ here.'
}
