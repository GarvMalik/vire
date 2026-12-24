/** Phase 8.2b (R8.2b.4, R8.2b.5): Finnish pronunciation engine, syllabification traps, and anti-spoiler resolution. */
import { describe, expect, it } from 'vitest'
import {
  finnishPronunciation,
  isPronunciationEligible,
  resolveAnswerPronunciation,
  resolveNotePronunciation,
  resolvePromptPronunciation,
  syllabifyFinnishWord,
} from '~/lib/finnish/pronunciation'

describe('Finnish offline pronunciation engine (R8.2b.4)', () => {
  it('splits CV boundaries, long vowels, diphthongs, geminates, and vowel hiatus accurately', () => {
    expect(syllabifyFinnishWord('tuli')).toEqual(['tu', 'li'])
    expect(syllabifyFinnishWord('tuuli')).toEqual(['tuu', 'li'])
    expect(syllabifyFinnishWord('tulli')).toEqual(['tul', 'li'])
    expect(syllabifyFinnishWord('vaikea')).toEqual(['vai', 'ke', 'a'])
    expect(syllabifyFinnishWord('korkea')).toEqual(['kor', 'ke', 'a'])
    expect(syllabifyFinnishWord('opettaja')).toEqual(['o', 'pet', 'ta', 'ja'])
    expect(syllabifyFinnishWord("vaa'an")).toEqual(['vaa', 'an'])
  })

  it('marks primary stress on syllable 1 without all-caps and decodes nk/ng/length/geminate traps', () => {
    expect(finnishPronunciation('tuli')).toBe('*tu*·li')
    expect(finnishPronunciation('tuuli')).toBe('*tuu*·li')
    expect(finnishPronunciation('tulli')).toBe('*tul*·li')
    expect(finnishPronunciation('pankki')).toBe('*pangk*·ki')
    expect(finnishPronunciation('kengät')).toBe('*keng*·ngät')
    expect(finnishPronunciation('kaupungin')).toBe('*kau*·pung·ngin')
    expect(finnishPronunciation('Helsinki')).toBe('*hel*·sing·ki')
    expect(finnishPronunciation('kahdeksan')).toBe('*kah*·dek·san')
    expect(finnishPronunciation('kaheksan')).toBe('*ka*·hek·san')
    // Zero uppercase characters anywhere in output (DESIGN.md S09).
    for (const w of ['pankki', 'kengät', 'kahdeksan', 'kaheksan', 'tuli', 'tuuli', 'tulli', 'Helsinki']) {
      const out = finnishPronunciation(w)
      expect(out).not.toBeNull()
      expect(out).toBe(out!.toLowerCase())
    }
  })

  it('handles short phrases (<= 4 words), loanword defaults, and returns null for > 4 words or sentences', () => {
    expect(finnishPronunciation('hyvää huomenta')).toBe('*hy*·vää *huo*·men·ta')
    expect(finnishPronunciation('pizza')).toBe('*pit*·sa')
    expect(finnishPronunciation('bussi')).toBe('*bus*·si')
    expect(finnishPronunciation('Minä menen huomenna kotiin nyt')).toBeNull()
    expect(isPronunciationEligible({ kind: 'sentence', text: 'Minä tulen.' })).toBe(false)
    expect(isPronunciationEligible({ kind: 'word', text: 'tuli', hasDialogue: true })).toBe(false)
  })

  it('respects active register (kirjakieli vs puhekieli) and explicit NoteDetail.pronunciation overrides', () => {
    expect(
      resolveNotePronunciation({
        track: 'fi',
        kind: 'word',
        lemma: 'kahdeksan',
        spoken: 'kaheksan',
        register: 'standard',
      }),
    ).toEqual({ respelling: '*kah*·dek·san', ipa: null })

    expect(
      resolveNotePronunciation({
        track: 'fi',
        kind: 'word',
        lemma: 'kahdeksan',
        spoken: 'kaheksan',
        register: 'spoken',
      }),
    ).toEqual({ respelling: '*ka*·hek·san', ipa: null })

    expect(
      resolveNotePronunciation({
        track: 'fi',
        kind: 'word',
        lemma: 'show',
        spoken: 'show',
        pronunciation: { respelling: '*shou*', ipa: '/ʃou/' },
        register: 'standard',
      }),
    ).toEqual({ respelling: '*shou*', ipa: '/ʃou/' })
  })
})

describe('Anti-spoiler pronunciation visibility rules (R8.2b.5)', () => {
  it('shows before-reveal pronunciation ONLY on recognition flip cards whose prompt is the target word/phrase', () => {
    const base = {
      track: 'fi' as const,
      kind: 'word' as const,
      lemma: 'pankki',
      spoken: 'pankki',
      promptText: 'pankki',
      promptLang: 'fi' as const,
    }
    expect(resolvePromptPronunciation({ ...base, mode: 'flip' })).toEqual({ respelling: '*pangk*·ki', ipa: null })
    // Production flip asking from English meaning must NOT spoil the target pronunciation.
    expect(resolvePromptPronunciation({ ...base, mode: 'flip', promptText: 'bank', promptLang: 'en' })).toBeNull()
    // Never before reveal on listen, typed, register, upgrade, or decide.
    for (const mode of ['listen', 'typed', 'register', 'upgrade', 'decide'] as const) {
      expect(resolvePromptPronunciation({ ...base, mode })).toBeNull()
    }
  })

  it('resolves answer pronunciation after reveal for target-language answers and omits English glosses on Finnish cards', () => {
    expect(
      resolveAnswerPronunciation({
        track: 'fi',
        kind: 'word',
        lemma: 'pankki',
        spoken: 'pankki',
        answerDisplay: 'pankki',
        answerLang: 'fi',
      }),
    ).toEqual({ respelling: '*pangk*·ki', ipa: null })

    expect(
      resolveAnswerPronunciation({
        track: 'fi',
        kind: 'word',
        lemma: 'pankki',
        spoken: 'pankki',
        answerDisplay: 'bank',
        answerLang: 'en',
      }),
    ).toBeNull()

    expect(
      resolveAnswerPronunciation({
        track: 'en',
        kind: 'word',
        lemma: 'chuffed',
        answerDisplay: 'chuffed',
        answerLang: 'en',
        pronunciation: { respelling: '*chuffed*', ipa: '/tʃʌft/' },
      }),
    ).toEqual({ respelling: '*chuffed*', ipa: '/tʃʌft/' })
  })
})

describe('Compounds', () => {
  it('REQ-037 divides a compound where its parts meet, with its endings', () => {
    expect(finnishPronunciation('isoisä')).toBe('*i*·so·i·sä')
    expect(finnishPronunciation('tyttöystävälle')).toBe('*tyt*·tö·ys·tä·väl·le')
    expect(finnishPronunciation('vastaanotto')).toBe('*vas*·taan·ot·to')
    expect(finnishPronunciation('työnantaja')).toBe('*työn*·an·ta·ja')
  })
})
