/**
 * The Voikko analyser behind our own interface (architecture.md section 5). Voikko reads its WASM and
 * dictionary from its own package folder, so this works in vitest, under tsx and in the built server,
 * where `traceDeps` copies the package. It analyses forms and cannot make them.
 */

export type Analysis = {
  /** Voikko's BASEFORM. */
  lemma: string
  /** Under Voikko's own names and values, such as CLASS, SIJAMUOTO, NUMBER, PERSON, MOOD and TENSE. */
  features: Record<string, string>
  /** The base forms of a compound's parts, such as ["auto", "talli"]. Empty for a simple word. */
  compound: string[]
}

export type FinnishAnalyzer = {
  /** Every reading of one word. Empty when the word is unknown, or is not one word. */
  analyse(word: string): Analysis[]
}

/** Longer than any real word, and short enough for Voikko's own limit. */
const LONGEST_WORD = 200
/** Fields that describe the analysis rather than the form. */
const NOT_FEATURES = new Set(['BASEFORM', 'WORDBASES', 'STRUCTURE', 'FSTOUTPUT', 'WORDIDS'])

/** `+auto(auto)+talli(talli)`. A base that starts with `+` is an ending, not a part. */
function compoundParts(wordbases: string | undefined): string[] {
  const parts = [...(wordbases ?? '').matchAll(/\(([^()]+)\)/g)].map((m) => m[1] ?? '').filter((base) => !base.startsWith('+'))
  return parts.length > 1 ? parts : []
}

/**
 * What Voikko finds but reports only in its raw output, such as `[Lt][Xp]olla[X]o[Tt][Ap][P3][Ny][Ef]nhan[Ef]`:
 * the particles -han, -pa and -s, and the case of an E infinitive.
 */
function unreported(raw: string): Record<string, string> {
  const features: Record<string, string> = {}
  const particle = /\[Fk[a-z]+\]\[Ef\](?:ko|kö|kin|kaan|kään)(\p{L}+)$/u.exec(raw)?.[1] ?? /(h[aä]n|p[aä]s?)\[Ef\]$/u.exec(raw)?.[1]
  // *-pas* is *-pa* in a lighter tone, not another particle.
  if (particle) features.CLITIC = particle.replaceAll('ä', 'a').replace(/^pas$/u, 'pa')
  const infinitive = /\[Tn2\](.+)$/u.exec(raw)?.[1]?.replace(/\[[^\]]*\]/gu, '')
  if (infinitive) features.SIJAMUOTO = /ss[aä]/u.test(infinitive) ? 'sisaolento' : 'keinonto'
  return features
}

async function load(): Promise<FinnishAnalyzer> {
  if (typeof window !== 'undefined') throw new Error('Voikko analyzer is strictly server-only (REQ-6103).')
  const { Voikko } = await import('@yongsk0066/voikko')
  const voikko = await Voikko.init()
  return {
    analyse(word) {
      const given = word.normalize('NFC').trim().replace(/[’ʼ]/gu, "'")
      if (given === '' || given.length > LONGEST_WORD || /\s/u.test(given)) return []
      return voikko.analyze(given).flatMap((raw) => {
        if (raw.BASEFORM === undefined) return []
        const features: Record<string, string> = {}
        for (const [name, value] of Object.entries(raw)) if (!NOT_FEATURES.has(name) && value !== undefined) features[name] = value
        Object.assign(features, unreported(raw.FSTOUTPUT ?? ''))
        return [{ lemma: raw.BASEFORM, features, compound: compoundParts(raw.WORDBASES) }]
      })
    },
  }
}

let loading: Promise<FinnishAnalyzer> | undefined
let loaded: FinnishAnalyzer | undefined

/** The analyser if `loadAnalyzer` has finished, for code that cannot wait. */
export const currentAnalyzer = (): FinnishAnalyzer | undefined => loaded

/** Loaded once per process. A failure is forgotten, so that a later call tries again. */
export function loadAnalyzer(): Promise<FinnishAnalyzer> {
  loading ??= load().then((analyzer) => (loaded = analyzer), (error: unknown) => {
    loading = undefined
    throw error
  })
  return loading
}
