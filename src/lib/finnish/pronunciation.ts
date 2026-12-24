/**
 * Offline written pronunciation guides for vocabulary words and short phrases (R8.2b.4, R8.2b.5).
 * Pure and deterministic: zero network calls, zero all-caps, zero em dashes.
 * Stressed syllables are wrapped in `*...*` markers and separated by middle dots (`·`).
 */
import type { Mode, Register, Track } from '../shared/card'
import type { NoteKind, PronunciationGuide } from '../shared/content'

const MAX_WORDS = 4
const VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y', 'ä', 'ö'])
const LONG_VOWELS = new Set(['aa', 'ee', 'ii', 'oo', 'uu', 'yy', 'ää', 'öö'])
const DIPHTHONGS = new Set([
  'ai', 'ei', 'oi', 'ui', 'yi', 'äi', 'öi',
  'au', 'eu', 'iu', 'ou',
  'ey', 'iy', 'äy', 'öy',
  'ie', 'uo', 'yö',
])

/** Common irregular Finnish loanwords when no explicit NoteDetail.pronunciation override is set. */
const FINNISH_LOANWORDS: Record<string, string> = {
  pizza: '*pit*·sa',
  pitsa: '*pit*·sa',
  shampoo: '*sham*·poo',
  show: '*shou*',
  bussi: '*bus*·si',
}

/**
 * Compounds in the course whose parts meet where the syllable rules would divide wrongly, found by comparing every
 * word with Voikko's hyphenation. `|` stands between the parts, and endings may follow.
 */
const COMPOUND_SEAMS = [
  'vuokran|antaj', 'muutto|ilmoitu', 'omistus|asun', 'vika|ilmoitu', 'irtisanomis|ai', 'yleis|avai', 'terveys|asem',
  'vastaan|ot', 'työn|antaj', 'vero|prosent', 'saapumis|ilmoitu', 'aines|os', 'kansan|edusta', 'vuoden|ai', 'iso|isä',
  'tyttö|ystäv',
].map((seam) => seam.split('|') as [string, string])

const isVowel = (ch: string): boolean => VOWELS.has(ch)

/** Strips outer punctuation while keeping internal hyphens and Finnish hiatus apostrophes. */
const stripEdgePunctuation = (token: string): string =>
  token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')

export function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/u).filter(Boolean).length
}

export function isPronunciationEligible(input: {
  kind: NoteKind
  text: string
  hasDialogue?: boolean | undefined
}): boolean {
  if (input.hasDialogue) return false
  if (input.kind !== 'word' && input.kind !== 'phrase') return false
  const words = countWords(input.text)
  return words >= 1 && words <= MAX_WORDS
}

/**
 * Splits a single lowercase Finnish word (no spaces or hyphens) into syllables using
 * Finnish CV onset rules, long-vowel/diphthong nuclei, and apostrophe hiatus splits.
 */
export function syllabifyFinnishWord(raw: string): string[] {
  const word = stripEdgePunctuation(raw.normalize('NFC').toLowerCase())
  if (!word) return []
  const seam = COMPOUND_SEAMS.find(([first, second]) => word.startsWith(first + second))
  if (seam) return [seam[0], word.slice(seam[0].length)].flatMap(syllabifyFinnishWord)
  // Apostrophe explicitly marks a vowel hiatus boundary (e.g. vaa'an -> vaa·an).
  if (word.includes("'") || word.includes('’')) {
    return word.split(/['’]/u).filter(Boolean).flatMap(syllabifyFinnishWord)
  }

  // Segment into alternating consonant clusters and single-syllable vowel nuclei.
  type Seg = { kind: 'v' | 'c'; text: string }
  const segs: Seg[] = []
  let i = 0
  let nucleusCount = 0
  while (i < word.length) {
    const ch = word[i] ?? ''
    if (isVowel(ch)) {
      const next = word[i + 1]
      const pair = next ? ch + next : ''
      const openingDiphthong = pair === 'ie' || pair === 'uo' || pair === 'yö'
      // Opening diphthongs (ie, uo, yö) stay together in syllable 1 or after a consonant onset.
      if (next && (LONG_VOWELS.has(pair) || (DIPHTHONGS.has(pair) && (!openingDiphthong || nucleusCount === 0 || segs.at(-1)?.kind === 'c')))) {
        segs.push({ kind: 'v', text: pair })
        i += 2
      } else {
        segs.push({ kind: 'v', text: ch })
        i += 1
      }
      nucleusCount++
    } else {
      let end = i + 1
      while (end < word.length && !isVowel(word[end] ?? '')) end++
      segs.push({ kind: 'c', text: word.slice(i, end) })
      i = end
    }
  }

  if (nucleusCount === 0) return [word]

  const syllables: string[] = []
  let current = ''
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s]
    if (!seg) continue
    if (seg.kind === 'v') {
      // Vowel hiatus: previous segment was already a vowel nucleus.
      if (current && segs[s - 1]?.kind === 'v') {
        syllables.push(current)
        current = seg.text
      } else {
        current += seg.text
      }
    } else {
      const hasBefore = s > 0
      const hasAfter = s < segs.length - 1
      if (!hasBefore) {
        current += seg.text
      } else if (!hasAfter) {
        current += seg.text
      } else {
        // Finnish CV rule: last consonant starts the next syllable; preceding consonants close the current one.
        const coda = seg.text.slice(0, -1)
        const onset = seg.text.slice(-1)
        syllables.push(current + coda)
        current = onset
      }
    }
  }
  if (current) syllables.push(current)
  return syllables
}

/**
 * Decodes Finnish spelling-to-sound traps across syllable boundaries:
 * - `nk` -> `ngk` (velar nasal before k, e.g. pankki -> pangk·ki, helsinki -> hel·sing·ki)
 * - `ng` -> `ng·ng` (geminate velar nasal, never hard g, e.g. kengät -> keng·ngät)
 */
function decodeFinnishTraps(syllables: string[]): string[] {
  const out = [...syllables]
  for (let i = 0; i < out.length - 1; i++) {
    const cur = out[i]
    const next = out[i + 1]
    if (!cur || !next) continue
    if (cur.endsWith('n') && next.startsWith('g')) {
      out[i] = `${cur.slice(0, -1)}ng`
      out[i + 1] = `ng${next.slice(1)}`
    } else if (cur.endsWith('n') && next.startsWith('k')) {
      out[i] = `${cur.slice(0, -1)}ng`
    } else if (cur.endsWith('nk') && next.startsWith('k')) {
      out[i] = `${cur.slice(0, -2)}ngk`
    }
  }
  return out
}

function formatFinnishToken(token: string): string | null {
  const cleaned = stripEdgePunctuation(token.normalize('NFC').toLowerCase())
  if (!cleaned) return null
  if (FINNISH_LOANWORDS[cleaned]) return FINNISH_LOANWORDS[cleaned]
  if (cleaned.includes('-')) {
    const parts = cleaned.split('-').filter(Boolean)
    const syllables = parts.flatMap((part) => {
      if (FINNISH_LOANWORDS[part]) return FINNISH_LOANWORDS[part].replaceAll('*', '').split('·')
      return decodeFinnishTraps(syllabifyFinnishWord(part))
    })
    if (syllables.length === 0) return null
    return [`*${syllables[0]}*`, ...syllables.slice(1)].join('·')
  }
  const syllables = decodeFinnishTraps(syllabifyFinnishWord(cleaned))
  if (syllables.length === 0) return null
  return [`*${syllables[0]}*`, ...syllables.slice(1)].join('·')
}

/**
 * Generates an offline readable Finnish pronunciation guide for a word or short phrase (<= 4 words).
 * Returns null for empty text or inputs longer than 4 words.
 */
export function finnishPronunciation(text: string): string | null {
  const words = text.trim().split(/\s+/u).filter(Boolean)
  if (words.length === 0 || words.length > MAX_WORDS) return null
  const rendered: string[] = []
  for (const word of words) {
    const formatted = formatFinnishToken(word)
    if (formatted) rendered.push(formatted)
  }
  return rendered.length > 0 ? rendered.join(' ') : null
}

export type ResolvedPronunciation = {
  respelling: string
  ipa: string | null
}

/** Resolves the pronunciation guide for an item in the active register, honoring overrides and length/kind caps. */
export function resolveNotePronunciation(input: {
  track: Track
  kind: NoteKind
  lemma: string
  spoken?: string | null | undefined
  pronunciation?: PronunciationGuide | null | undefined
  hasDialogue?: boolean | undefined
  register?: Register | undefined
}): ResolvedPronunciation | null {
  const useSpoken = input.track === 'fi' && input.register === 'spoken' && Boolean(input.spoken)
  const targetText = useSpoken ? (input.spoken as string) : input.lemma
  if (!isPronunciationEligible({ kind: input.kind, text: targetText, hasDialogue: input.hasDialogue })) return null

  const guide = input.pronunciation ?? null
  if (input.track === 'en') {
    if (!guide?.respelling) return null
    return { respelling: guide.respelling, ipa: guide.ipa ?? null }
  }

  if (useSpoken) {
    if (guide?.spokenRespelling) return { respelling: guide.spokenRespelling, ipa: null }
    if (input.spoken && input.spoken !== input.lemma) {
      const generated = finnishPronunciation(input.spoken)
      return generated ? { respelling: generated, ipa: null } : null
    }
  }
  if (guide?.respelling) return { respelling: guide.respelling, ipa: guide.ipa ?? null }
  const generated = finnishPronunciation(targetText)
  return generated ? { respelling: generated, ipa: null } : null
}

const flat = (text: string) => text.normalize('NFC').replace(/[^\p{L}\p{N}\s'-]+/gu, '').replace(/\s+/gu, ' ').trim().toLowerCase()

/**
 * Anti-spoiler rule (R8.2b.5):
 * Returns a before-reveal prompt pronunciation ONLY for recognition `flip` cards where the prompt text
 * IS the target word/phrase itself. Never returns anything for listen, typed, register, upgrade, or decide.
 */
export function resolvePromptPronunciation(input: {
  mode: Mode
  track: Track
  kind: NoteKind
  lemma: string
  spoken?: string | null
  promptText: string
  promptLang: Track
  pronunciation?: PronunciationGuide | null
  hasDialogue?: boolean
}): ResolvedPronunciation | null {
  if (input.mode !== 'flip') return null
  if (input.promptLang !== input.track) return null
  const p = flat(input.promptText)
  const matchesLemma = p === flat(input.lemma)
  const matchesSpoken = Boolean(input.spoken) && p === flat(input.spoken as string)
  if (!matchesLemma && !matchesSpoken) return null
  return resolveNotePronunciation({
    track: input.track,
    kind: input.kind,
    lemma: input.lemma,
    spoken: input.spoken,
    pronunciation: input.pronunciation,
    hasDialogue: input.hasDialogue,
    register: matchesSpoken && !matchesLemma ? 'spoken' : 'standard',
  })
}

/**
 * After-reveal pronunciation for the revealed answer headword (when eligible).
 * For Finnish `flip` cards whose answer is an English gloss (answerLang !== track), resolves the target
 * Finnish headword only if the card's answer is in the target language or matches the item headword.
 */
export function resolveAnswerPronunciation(input: {
  track: Track
  kind: NoteKind
  lemma: string
  spoken?: string | null
  answerDisplay: string
  answerLang: Track
  pronunciation?: PronunciationGuide | null
  hasDialogue?: boolean
  register?: Register
}): ResolvedPronunciation | null {
  if (input.answerLang !== input.track) return null
  if (!isPronunciationEligible({ kind: input.kind, text: input.answerDisplay, hasDialogue: input.hasDialogue })) return null
  const a = flat(input.answerDisplay)
  const matchesLemma = a === flat(input.lemma)
  const matchesSpoken = Boolean(input.spoken) && a === flat(input.spoken as string)
  if (matchesLemma || matchesSpoken) {
    return resolveNotePronunciation({
      track: input.track,
      kind: input.kind,
      lemma: input.lemma,
      spoken: input.spoken,
      pronunciation: input.pronunciation,
      hasDialogue: input.hasDialogue,
      register: input.register ?? (matchesSpoken && !matchesLemma ? 'spoken' : 'standard'),
    })
  }
  if (input.track === 'fi') {
    const generated = finnishPronunciation(input.answerDisplay)
    return generated ? { respelling: generated, ipa: null } : null
  }
  return null
}
