/**
 * The content check (`pnpm content:check`): reads src/content, holds every written Finnish word against
 * the analyser, and every spoken form against the spoken rules and src/content/spoken-forms.json.
 * The analyser proves that a form exists, not that a sentence is natural.
 *
 *   tsx scripts/validate-finnish.ts [--complete] [--dir <content folder>] [--only <part of a file name>] ...
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { readContent, type Content } from '../src/content/read.server'
import { answerOf, sentenceOf, shownOrder, shownText } from '../src/lib/finnish/build'
import { loadAnalyzer, type Analysis, type FinnishAnalyzer } from '../src/lib/nlp/finnish-analyzer'
import { PictureName, splitForms, type CardAnswer, type Example } from '../src/lib/shared/card'
import { NoteDetail, type ContentNote } from '../src/lib/shared/content'

const line = z.string().trim().min(1)
/** `addable`: speech may add the word where the standard sentence has none, such as a pronoun. */
const SpokenForms = z.array(z.strictObject({ form: line, standard: line, reason: line, addable: z.boolean().optional() }))
const Exceptions = z.array(z.strictObject({ word: line, reason: line, source: line, file: line.optional() }))

const Pictures = z.array(z.strictObject({ name: PictureName, word: line, set: line, description: line }))
/** All that a picture may be made of. They are put into the page as they are, so nothing else is let in (REQ-029). */
const SHAPES = /^(?:svg|g|path|rect|circle|ellipse|clipPath)$/u
const SHAPE_ATTRIBUTES = /^(?:xmlns|viewBox|id|d|x|y|cx|cy|r|rx|ry|width|height|transform|opacity|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-dasharray|clip-path)$/u

/** What is wrong with one picture file. `known` are the colour tokens of tokens.css. */
export function checkPicture(svg: string, known: ReadonlySet<string>): string[] {
  const found = new Set<string>()
  const rest = svg.replace(/<(\/?)([A-Za-z]+)((?:\s+[A-Za-z-]+="[^"<>&]*")*)\s*\/?>/gu, (_all, close: string, tag: string, attributes: string) => {
    if (!SHAPES.test(tag)) found.add(`<${tag}> is not allowed`)
    if (close) return ''
    for (const [, name = '', value = ''] of attributes.matchAll(/([A-Za-z-]+)="([^"]*)"/gu)) {
      if (!SHAPE_ATTRIBUTES.test(name)) found.add(`the attribute ${name} is not allowed`)
      if (name === 'xmlns' ? value !== 'http://www.w3.org/2000/svg' : /:|\/\//u.test(value)) found.add(`${name} points outside the file`)
      if (name === 'clip-path' && !/^url\(#[a-z0-9-]+\)$/u.test(value)) found.add('clip-path must name a shape in the file')
      if (name === 'fill' || name === 'stroke') {
        const token = /^var\((--pic-[a-z-]+)\)$/u.exec(value)?.[1]
        if (value !== 'none' && (token === undefined || !known.has(token))) found.add(`${name} "${value}" is not a picture colour`)
      }
    }
    return ''
  })
  if (rest.trim() !== '') found.add('holds something that is not a shape')
  if (!svg.startsWith('<svg ')) found.add('is not an SVG')
  return [...found]
}

/** The names that items may use, each with what it shows, and what is wrong with the files. */
export function readPictures(dir: string, tokens: string): { names: Map<string, string>; words: Map<string, string>; problems: Finding[] } {
  const problems: Finding[] = []
  const add = (file: string, message: string) => problems.push({ file: `pictures/${file}`, path: '', word: null, message })
  const known = new Set([...tokens.matchAll(/^\s*(--pic-[a-z-]+):/gmu)].map((m) => m[1] ?? ''))
  const files = new Set(readdirSync(dir).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)))
  const listed = Pictures.safeParse(JSON.parse(readFileSync(join(dir, 'pictures.json'), 'utf8')))
  const names = new Map<string, string>()
  const words = new Map<string, string>()
  if (!listed.success) for (const issue of listed.error.issues) add('pictures.json', `${issue.path.join('.')}: ${issue.message}`)
  else
    for (const { name, word, description } of listed.data) {
      if (names.has(name)) add(name, 'is listed twice')
      names.set(name, description)
      words.set(name, word)
      if (!files.has(name)) add(name, 'has no file')
      if (lower(description).split(/[^\p{L}-]+/u).includes(lower(word)) && !SAME_IN_BOTH.has(word)) add(name, 'the description gives the Finnish word away')
    }
  for (const name of files) {
    if (!names.has(name)) add(name, 'has no description in pictures.json')
    for (const message of checkPicture(readFileSync(join(dir, `${name}.svg`), 'utf8'), known)) add(name, message)
  }
  return { names, words, problems }
}
/** Words that are the same in Finnish and English. */
const SAME_IN_BOTH = new Set(['pasta', 'tennis', 'piano', 'sauna'])

export type Finding = { file: string; path: string; word: string | null; message: string }
/** `pending` is what the manifest promises and is not written yet. It fails only with `complete`. */
export type Report = { problems: Finding[]; pending: string[]; unused: string[] }

const lower = (text: string) => text.normalize('NFC').toLowerCase().replace(/[’ʼ]/gu, "'")
/** For comparing whole answers and sentences. */
const plain = (text: string) => lower(text).replace(/[.,;:!?…"“”]/gu, ' ').replace(/\s+/gu, ' ').trim()

const vowels = 'aeiouyäöå'
/** `*-lla*`, `*t→d*`, `*kk*` and `*aa*` name endings, changes and sounds, not words. */
const isNotation = (token: string) =>
  token.startsWith('-') || token.endsWith('-') || token.length === 1 || (token !== 'oo' && [...token].every((c) => c === token[0])) || ![...token.toLowerCase()].some((c) => vowels.includes(c))

export const words = (text: string): string[] =>
  (text.replace(/\S*→\S*/gu, ' ').match(/-?\p{L}+(?:[-'’:]\p{L}+)*-?/gu) ?? []).filter((token) => !isNotation(token))

const marks = (text: string) => splitForms(text).filter((part) => part.form).flatMap((part) => words(part.text))

/* ---------------------------------------------------------------- spoken and regional rules */

type Rule = (word: string) => string | string[]
/** Everything after the first run of vowels, where speech reduces what the stressed syllable keeps. */
const unstressed = (change: (rest: string) => string[]): Rule => (word) => {
  const head = /^[^aeiouyäöå]*[aeiouyäöå]+/u.exec(word)?.[0] ?? word
  return change(word.slice(head.length)).map((rest) => head + rest)
}
/** Each place by itself: a compound has more than one, and only some of them may change. */
const oneAt = (text: string, pattern: RegExp, to: string) =>
  [...text.matchAll(pattern)].map((m) => text.slice(0, m.index) + m[0].replace(new RegExp(pattern.source, 'u'), to) + text.slice(m.index + m[0].length))
const SPOKEN_RULES: Rule[] = [
  (w) => w.replace(/si$/u, 's'), // viisi, olisi, taloksi
  (w) => w.replace(/(l|s)\1[aä]$/u, '$1'), // meillä, talossa
  (w) => w.replace(/([sl]t)[aä]$/u, '$1'), // talosta, talolta
  (w) => w.replace(/([oeö]it)[aä]$/u, '$1'), // omenoita
  (w) => w.replace(/k[oö]$/u, 'ks'), // onko
  (w) => w.replace(/([nlrs][uy])t$/u, '$1'), // tullut
  (w) => w.replace(/kin$/u, 'ki'), // jotenkin
  unstressed((w) => oneAt(w, /([aäoöuy])i/gu, '$1')), // punainen
  unstressed((w) => [w.replace(/e[aä]/gu, 'ee').replace(/oa/gu, 'oo').replace(/öä/gu, 'öö').replace(/i[aä]/gu, 'ii')]), // kauhea, kahvia
  (w) => w.replace(/hd/gu, 'h'), // kahden, tehdä
]
/** For recognition only: Tampere and Häme. */
const REGIONAL_RULES: Rule[] = [
  (w) => w.replace(/d/gu, 'r'), // pöydällä
  (w) => w.replace(/ts/gu, 'tt'), // metsä
  (w) => w.replace(/uo/gu, 'ua').replace(/yö/gu, 'yä').replace(/ie/gu, 'iä'), // nuori
  (w) => w.replace(/(ää|iä|ie)ll/gu, '$1l'), // täällä, siellä
]

const derived = new Map<string, Set<string>>()

/** The word and what up to three rules make of it. */
export function variants(word: string, regional = false): Set<string> {
  const id = `${regional ? 'r' : 's'}:${word}`
  const known = derived.get(id)
  if (known) return known
  const rules = regional ? [...SPOKEN_RULES, ...REGIONAL_RULES] : SPOKEN_RULES
  const seen = new Set([word])
  let last = [word]
  for (let step = 0; step < 3; step++) {
    last = last.flatMap((from) => rules.flatMap((rule) => rule(from)).filter((to) => !seen.has(to) && (seen.add(to), true)))
  }
  derived.set(id, seen)
  return seen
}

/* ---------------------------------------------------------------- the check */

type Language = 'standard' | 'spoken'

/** An English headword as it is compared: *a cop-out*, *Cop out* and *to cop out* are one (R7.1.4). */
export const headword = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’ʼ]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(?:(?:a|an|the|to) )+(?=.)/u, '')

export function validateContent(dir: string, analyzer: FinnishAnalyzer, options: { complete?: boolean; pictures?: ReadonlyMap<string, string>; pictureWords?: ReadonlyMap<string, string> } = {}): Report {
  const { content, problems: schema } = readContent(dir)
  const problems: Finding[] = schema.map((p) => ({ ...p, word: null }))
  const pending: string[] = []
  const add = (file: string, path: string, message: string, word: string | null = null) => problems.push({ file, path, word, message })

  const list = <T>(name: string, shape: z.ZodType<T[]>): T[] => {
    // `exceptions.json`, and `exceptions.verbs.json` beside it, so that several people can write at once.
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f === `${name}.json` || (f.startsWith(`${name}.`) && f.endsWith('.json'))).sort() : []
    return files.flatMap((file) => {
      try {
        const parsed = shape.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')))
        if (parsed.success) return parsed.data
        for (const issue of parsed.error.issues) add(file, issue.path.join('.'), issue.message)
      } catch (error) {
        add(file, '', error instanceof Error ? error.message : 'cannot be read')
      }
      return []
    })
  }
  const spokenForms = list('spoken-forms', SpokenForms)
  const exceptions = list('exceptions', Exceptions)
  const repeated = new Map(list('repeated-words', z.array(z.strictObject({ word: line, items: z.int().min(2) }))).map((r) => [r.word.toLowerCase(), r.items]))
  const used = new Set<number>()

  const listed = new Map<string, typeof spokenForms>()
  for (const entry of spokenForms) listed.set(lower(entry.form), [...(listed.get(lower(entry.form)) ?? []), entry])

  const cache = new Map<string, Analysis[]>()
  const analyse = (word: string) => {
    let found = cache.get(word)
    if (!found) {
      found = analyzer.analyse(word)
      if (found.length === 0 && word !== lower(word)) found = analyzer.analyse(lower(word))
      cache.set(word, found)
    }
    return found
  }
  const excepted = (file: string, word: string) => {
    const i = exceptions.findIndex((e) => lower(e.word) === lower(word) && (!e.file || e.file === file))
    if (i >= 0) used.add(i)
    return i >= 0
  }

  /**
   * `spokenToo`: a listed spoken form may stand here, because the item is about speech or cites it.
   * `heard`: the words of the spoken examples beside it, which are checked against their standard sentences.
   */
  const check = (file: string, path: string, list: string[], spokenToo = false, heard?: Set<string>) => {
    for (const word of list) {
      if (analyse(word).length > 0 || excepted(file, word)) continue
      if (spokenToo && (listed.has(lower(word)) || heard?.has(lower(word)))) continue
      add(file, path, 'the analyser does not know this word', word)
    }
  }

  /** Is this spoken word what speech makes of the standard sentence beside it? */
  const explains = (standard: string[], word: string, regional: boolean): boolean => {
    const s = standard.map(lower)
    const t = lower(word)
    if (s.some((from) => variants(from, regional).has(t))) return true
    for (const entry of listed.get(t) ?? []) {
      if (entry.addable || words(entry.standard).every((w) => s.includes(lower(w)))) return true
    }
    const spoken = analyse(t)
    const readings = s.flatMap(analyse)
    const we = s.includes('me') || readings.some((r) => r.features.PERSON === '1' && r.features.NUMBER === 'plural')
    return spoken.some((a) =>
      readings.some((r) => {
        if (r.lemma !== a.lemma) return false
        if (we && (a.features.PERSON === '4' || a.features.PARTICIPLE === 'past_passive')) return true
        // With the passive the total object is in the basic form: allekirjoitimme sopimuksen, me ... sopimus.
        if (we && r.features.SIJAMUOTO === 'omanto' && a.features.SIJAMUOTO === 'nimento') return true
        if (r.features.PERSON === '3' && r.features.NUMBER === 'plural') return a.features.PERSON === '3' && a.features.NUMBER === 'singular'
        return r.features.POSSESSIVE !== undefined && a.features.POSSESSIVE === undefined && r.features.NUMBER === a.features.NUMBER
      }),
    )
  }
  const speech = (file: string, path: string, standard: string, spoken: string, regional = false) => {
    const from = words(standard)
    for (const word of words(spoken)) {
      if (explains(from, word, regional) || excepted(file, word)) continue
      add(file, path, `no ${regional ? 'regional' : 'spoken'} rule or entry in spoken-forms.json explains this from “${standard}”`, word)
    }
  }
  /** Each word comes from the standard line or is real by itself: known, listed, or a known word without its last letter, *maksanu*. */
  const reworded = (file: string, path: string, standard: string, spoken: string) => {
    const cut = (word: string) => ['t', 'n', 'i'].some((end) => analyse(word + end).length > 0 && variants(lower(word + end)).has(lower(word)))
    check(file, path, words(spoken).filter((word) => !cut(word) && !explains(words(standard), word, false)), true)
  }
  const example = (file: string, path: string, e: Example) => {
    check(file, `${path}.standard`, words(e.standard))
    if (e.spoken && e.reworded) reworded(file, `${path}.spoken`, e.standard, e.spoken)
    else if (e.spoken) speech(file, `${path}.spoken`, e.standard, e.spoken)
    if (e.regional) speech(file, `${path}.regional`, e.standard, e.regional, true)
  }

  /** Marks in running text, wherever it is in an item. */
  const prose = (file: string, path: string, value: unknown) => {
    if (typeof value === 'string') check(file, path, marks(value), true)
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) if (key !== 'doubt' && key !== 'exercises') prose(file, path ? `${path}.${key}` : key, inner)
    }
  }

  const typedCard = (file: string, path: string, answer: CardAnswer, isSpeech: boolean) => {
    for (const form of answer.accept) {
      if (form.trim().includes(' ')) continue
      if (answer.lemma === null || answer.features === null) {
        if (!isSpeech) add(file, path, 'a typed Finnish card needs the lemma and features of its answer', form)
        continue
      }
      const wanted = Object.entries(answer.features)
      // With a possessive ending the basic form and the genitive are one form, *sykkeeni*, and the analyser names only the first.
      const same = (a: Analysis, k: string, v: string) => a.features[k] === v || (k === 'SIJAMUOTO' && v === 'omanto' && a.features.POSSESSIVE !== undefined && a.features[k] === 'nimento')
      const fits = analyse(form).some((a) => a.lemma === answer.lemma && wanted.every(([k, v]) => same(a, k, v)))
      if (!fits && !excepted(file, form)) add(file, path, `the analyser does not read this as ${answer.lemma} ${JSON.stringify(answer.features)}`, form)
    }
  }

  /** The app shows these lines as they are, so `*form*` marks would be seen as asterisks. */
  const asDrawn = (examples: Example[]) => examples.map((e) => [e.standard, e.spoken, e.regional])
  const unmarked = (file: string, path: string, value: unknown) => {
    if (JSON.stringify(value).includes('*')) add(file, path, 'marks with * in a line that is shown as it is')
  }

  /** A register card asks for the other line of an example, in the register it names (REQ-011). */
  const registerCard = (file: string, path: string, card: ContentNote['cards'][number]) => {
    const { prompt, answer } = card
    const to = answer.register
    if (!to || prompt.lang !== 'fi' || answer.lang !== 'fi') return add(file, path, 'a register card is Finnish on both sides and names the register of its answer')
    const [from, into] = to === 'spoken' ? (['standard', 'spoken'] as const) : (['spoken', 'standard'] as const)
    const pair = answer.examples.find((e) => !e.reworded && e.spoken !== null && plain(e.spoken) !== plain(e.standard) && plain(e[from] ?? '') === plain(prompt.text) && plain(e[into] ?? '') === plain(answer.display))
    if (!pair) add(file, path, 'the sentence and its answer are not the two registers of an example', answer.display)
    for (const form of answer.accept) {
      // Another way of saying it must still be what speech makes of the sentence shown; a written one must be standard.
      if (to === 'spoken') speech(file, `${path}.answer.accept`, prompt.text, form)
      else check(file, `${path}.answer.accept`, words(form))
    }
  }

  /** A turn of a conversation: the learner compares, so there is a choice of good answers, each with its English (REQ-034). */
  const talkCard = (file: string, path: string, card: ContentNote['cards'][number], n: ContentNote) => {
    const { prompt, answer } = card
    if (prompt.lang !== 'en' || answer.lang !== 'fi') add(file, path, 'a conversation asks in English and is answered in Finnish')
    if (new Set(answer.accept.map(plain)).size < 2 || answer.accept.length > 4) add(file, path, 'a conversation needs 2 to 4 different good answers')
    if (answer.accept[0] !== answer.display || answer.examples.length !== answer.accept.length) add(file, path, 'the good answers and their two registers do not go together')
    if (JSON.stringify([...(prompt.turns ?? []), { ...answer.examples[0], who: 'you' }, ...(answer.turns ?? [])].map((t) => [t.who, t.standard])) !== JSON.stringify(n.detail.dialogue?.map((t) => [t.who, t.standard])))
      add(file, path, 'the turns are not those of the item')
    for (const e of answer.examples) if (!e.gloss) add(file, path, 'a good answer needs its English', e.standard)
  }

  /** An English rewrite: model answers to compare with, and what makes them better (REQ-006, mode 6). */
  const upgradeCard = (file: string, path: string, card: ContentNote['cards'][number]) => {
    const { prompt, answer } = card
    if (prompt.lang !== 'en' || answer.lang !== 'en') add(file, path, 'an upgrade card is English')
    if (new Set(answer.accept.map(plain)).size < 2 || answer.accept.length > 4) add(file, path, 'an upgrade card needs 2 to 4 different model answers')
    if (answer.accept[0] !== answer.display) add(file, path, 'the first model answer is the one shown', answer.display)
    if (!answer.note) add(file, path, 'an upgrade card needs a rule for what the better version does')
  }

  const note = (file: string, at: string, n: ContentNote, spokenItem: boolean) => {
    const fi = n.key.startsWith('fi.')
    if (n.reviewStatus === 'reviewed' && n.doubt) add(file, at, 'reviewed, although a doubt stands')
    const { picture } = n.detail
    if (picture !== undefined && options.pictures && !options.pictures.has(picture)) add(file, at, `there is no picture called ${picture}`)
    if (picture !== undefined && (!fi || n.kind === 'concept')) add(file, at, 'a picture is for a Finnish word, not for a rule or an English item')
    const layer: Language = spokenItem ? 'spoken' : 'standard'
    const loose = layer === 'spoken'

    if (fi) {
      prose(file, at, { nuance: n.detail.nuance, gloss: n.gloss, near: n.detail.near, collocations: n.detail.collocations })
      if (n.kind !== 'concept') {
        check(file, `${at}.lemma`, words(n.lemma), loose)
        if (n.detail.spoken === null) add(file, `${at}.detail.spoken`, 'a Finnish word needs its spoken form', n.lemma)
        // One word that speech says in several, *tullessani* and *kun mä tulin*, has nothing to be compared with.
        else if (words(n.lemma).length === 1 && words(n.detail.spoken).length > 1) reworded(file, `${at}.detail.spoken`, n.lemma, n.detail.spoken)
        else speech(file, `${at}.detail.spoken`, [n.lemma, ...n.detail.forms.map((f) => f.form)].join(' '), n.detail.spoken)
      }
      n.detail.forms.forEach((f, i) => check(file, `${at}.detail.forms.${i}`, words(f.form), loose))
      n.detail.examples.forEach((e, i) => example(file, `${at}.detail.examples.${i}`, e))
      n.detail.dialogue?.forEach((t, i) => {
        example(file, `${at}.detail.dialogue.${i}`, t)
        if (!t.gloss) add(file, `${at}.detail.dialogue.${i}`, 'a turn needs its English', t.standard)
      })
    }

    unmarked(file, `${at}.detail`, { examples: asDrawn(n.detail.examples), dialogue: asDrawn(n.detail.dialogue ?? []), forms: n.detail.forms, collocations: n.detail.collocations, near: n.detail.near.map((x) => x.text) })

    n.cards.forEach((card, i) => {
      const path = `${at}.cards.${i}`
      const { prompt, answer, mode } = card
      unmarked(file, path, [prompt.instruction, prompt.cue, prompt.options, prompt.audio, answer.display, answer.accept, asDrawn(answer.examples)])
      const heard = new Set(answer.examples.flatMap((e) => [...words(e.spoken ?? ''), ...words(e.regional ?? '')]).map(lower))
      if (fi) prose(file, path, { prompt, note: answer.note, reject: answer.reject, form: answer.form, examples: answer.examples })
      if (prompt.audio) {
        if (mode !== 'listen') add(file, `${path}.prompt.audio`, 'only a listening card can have its own audio')
        if (fi) check(file, `${path}.prompt.audio`, words(prompt.audio), loose || answer.register === 'spoken', heard)
      }
      if (prompt.lang === 'fi') {
        // The sentence shown to be written out is speech, held against its pair in `registerCard`. So is one with a gap for a spoken word.
        check(file, `${path}.prompt.text`, words(prompt.text), loose || (mode === 'register' ? answer.register === 'standard' : answer.register === 'spoken'), heard)
        // *tas…* is the beginning of the answer, not a word.
        const begins = /^(\p{L}+)…$/u.exec(prompt.cue ?? '')?.[1]
        if (begins !== undefined && !answer.accept.some((a) => lower(a).startsWith(lower(begins)))) add(file, `${path}.prompt.cue`, 'no accepted answer begins like the cue', prompt.cue)
        check(file, `${path}.prompt.cue`, words((prompt.cue ?? '').replace(/\p{L}+…/gu, '')), loose, heard)
      }
      if (answer.lang === 'fi') {
        for (const text of [answer.display, ...answer.accept]) check(file, `${path}.answer`, words(text), loose || answer.register === 'spoken', heard)
        for (const text of prompt.options ?? []) check(file, `${path}.prompt.options`, words(text), loose || answer.register === 'spoken', heard)
        if (answer.lemma) check(file, `${path}.answer.lemma`, words(answer.lemma), loose)
      }
      if (fi && answer.note?.contrast) {
        const { a, b } = answer.note.contrast
        for (const text of [a, b]) check(file, `${path}.answer.note.contrast`, words(text), true)
      }
      if (fi) answer.examples.forEach((e, j) => example(file, `${path}.answer.examples.${j}`, e))

      const accepted = [...answer.accept, answer.display].map(plain)
      for (const entry of answer.reject) {
        if (accepted.includes(plain(entry.text))) add(file, `${path}.answer.reject`, 'rejected and also accepted', entry.text)
      }
      if (prompt.picture) {
        if (!fi || mode !== 'typed') add(file, path, 'only a typed Finnish card can ask with a picture')
        const { name, alt } = prompt.picture
        if (options.pictures && options.pictures.get(name) !== alt) add(file, `${path}.prompt.picture`, `there is no picture ${name} that shows “${alt}”`)
        const shows = options.pictureWords?.get(name)
        if (shows !== undefined && lower(shows) !== lower(n.lemma)) add(file, `${path}.prompt.picture`, `the picture shows ${shows}, not this word`, n.lemma)
      }
      const shown = [prompt.text, prompt.cue, prompt.gloss, prompt.picture?.alt, ...(prompt.turns ?? []).flatMap((t) => [t.standard, t.spoken])].map((text) => ` ${plain(text ?? '')} `)
      if (prompt.audio) {
        const clip = plain(prompt.audio)
        if (shown.some((s) => s.includes(` ${clip} `))) add(file, `${path}.prompt`, 'the spoken clip is visible in the prompt, cue or gloss', prompt.audio)
      }
      for (const form of new Set(accepted)) {
        const seen = (text: string) => shown.some((s) => s.includes(` ${text} `))
        // A choice may be named in its question, as long as the others are named too.
        if (seen(form) && !(prompt.options && prompt.options.every((o) => seen(plain(o))))) {
          add(file, `${path}.prompt`, 'the answer is visible in the prompt, cue or gloss', form)
        }
      }
      if (prompt.options && !prompt.options.includes(answer.display)) add(file, `${path}.prompt.options`, 'the answer is not one of the options', answer.display)
      if (mode === 'register') registerCard(file, path, card)
      if (mode === 'upgrade' && prompt.turns) talkCard(file, path, card, n)
      else if (mode === 'upgrade') upgradeCard(file, path, card)
      else if (prompt.turns) add(file, path, 'only an upgrade card can hold a conversation')
      if (mode !== 'register' && mode !== 'upgrade' && n.cards.slice(0, i).some((c) => c.mode === 'register' || c.mode === 'upgrade')) add(file, path, 'register and upgrade cards go last in their note')

      if (mode !== 'typed' || answer.lang !== 'fi') return
      typedCard(file, `${path}.answer`, answer, spokenItem || answer.register === 'spoken')
      // *Kuvassa on ___.* is the question of a picture, not a sentence to learn.
      if (!prompt.text.includes('___') || prompt.picture) return
      // Speech may show a shorter accepted form than the model answer, so any accepted form may fill the gap.
      const filled = answer.accept.map((form) => plain(prompt.text.replace('___', form)))
      if (!answer.examples.some((e) => filled.includes(plain(e.standard)) || (e.spoken !== null && filled.includes(plain(e.spoken))))) {
        add(file, `${path}.prompt.text`, 'the sentence with the answer filled in is not among the card’s examples', filled[0] ?? prompt.text)
      }
    })
  }

  /**
   * The exercises of a chapter (REQ-035) and which items its sections explain (R7.3.4). A gap is held to the
   * rules of a typed card, and so is every base word of a sentence to build.
   */
  const exercises = (file: string, chapter: Content['chapters'][number], spokenItem: boolean) => {
    const { body } = chapter
    const slugs = new Set(chapter.notes.map((n) => n.key.slice(chapter.key.length + 1)))
    const said = new Set([...body.sections.flatMap((s) => s.examples), ...chapter.notes.flatMap((n) => [...n.detail.examples, ...n.cards.flatMap((c) => c.answer.examples)])].map((e) => plain(e.standard)))
    const explained = new Map<string, number>()
    body.sections.forEach((section, i) => {
      const at = `body.sections.${i}`
      for (const key of section.items ?? []) {
        if (!chapter.notes.some((n) => n.key === key)) add(file, `${at}.items`, 'the chapter has no such item', key)
        else if (explained.has(key)) add(file, `${at}.items`, `already explained by section ${(explained.get(key) ?? 0) + 1}`, key)
        explained.set(key, i)
      }
      const inSight = new Set(words([section.text.replaceAll('*', ' '), ...section.examples.map((e) => e.standard), ...(section.table?.rows ?? []).flat().map((cell) => cell.replaceAll('|', ''))].join(' ')).map(lower))
      section.exercises?.forEach((exercise, j) => {
        const path = `${at}.exercises.${j} (${exercise.slug})`
        if (slugs.has(exercise.slug)) add(file, path, 'the chapter already has an item or exercise with this name', exercise.slug)
        slugs.add(exercise.slug)
        const sentence = exercise.kind === 'build' ? sentenceOf(exercise) : exercise.prompt.text.replace('___', exercise.answer.display)
        if (said.has(plain(sentence))) add(file, path, 'the chapter already says this sentence', sentence)
        said.add(plain(sentence))
        if (exercise.kind !== 'build') {
          const { prompt, answer } = exercise
          note(file, path, { key: `${chapter.key}.${exercise.slug}`, kind: 'concept', lemma: exercise.slug, pos: null, cefr: chapter.cefr, gloss: null, detail: NoteDetail.parse({ nuance: null, spoken: null, forms: [], examples: [] }), cards: [{ mode: 'typed', prompt, answer }], source: chapter.source, licence: chapter.licence, reviewStatus: 'needs-review', doubt: null }, spokenItem)
          if (exercise.kind === 'try') for (const form of answer.accept) if (inSight.has(lower(form))) add(file, path, 'the section just above says the answer', form)
          return
        }
        prose(file, `${path}.rule`, [exercise.rule, exercise.otherwise?.map((o) => o.reason)])
        const shown = exercise.pieces.map((p) => ` ${plain(shownText(p))} `).concat(` ${plain(exercise.gloss)} `)
        for (const piece of exercise.pieces) {
          check(file, `${path}.pieces`, words(`${piece.text} ${piece.form?.base ?? ''}`), spokenItem)
          if (!piece.form) continue
          typedCard(file, `${path}.pieces`, answerOf(piece.form), spokenItem)
          for (const { text, reason } of piece.form.reject) {
            prose(file, `${path}.reject`, reason)
            if (piece.form.accept.some((a) => plain(a) === plain(text))) add(file, `${path}.reject`, 'rejected and also accepted', text)
          }
          for (const form of piece.form.accept) if (shown.some((s) => s.includes(` ${plain(form)} `))) add(file, path, 'the answer is visible in a piece or the meaning', form)
        }
        for (const order of [...exercise.orders, ...(exercise.otherwise ?? []).map((o) => o.order)]) {
          if (new Set(order).size !== exercise.pieces.length || order.length !== exercise.pieces.length || order.some((k) => k >= exercise.pieces.length)) add(file, `${path}.orders`, 'an order does not use every piece once', order.join(' '))
        }
        if (exercise.orders.some((order) => String(order) === String(shownOrder(exercise)))) add(file, path, 'the pieces are shown in a right order')
      })
    })
  }

  /* files, keys and the manifest */
  const files = new Map<string, string>()
  for (const folder of ['chapters', 'packs']) {
    if (!existsSync(join(dir, folder))) continue
    for (const name of readdirSync(join(dir, folder), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json')).sort()) {
      try {
        const { key } = JSON.parse(readFileSync(join(dir, folder, name), 'utf8')) as { key?: unknown }
        if (typeof key !== 'string') continue
        const file = `${folder}/${name}`
        const first = files.get(key)
        if (first) add(file, 'key', `duplicate key, also in ${first}`, key)
        else files.set(key, file)
      } catch {
        // readContent has reported it.
      }
    }
  }
  const unique = (file: string, seen: Set<string>, key: string, path: string) => {
    if (seen.has(key)) add(file, path, 'duplicate key', key)
    seen.add(key)
  }
  const keys = new Set<string>()
  const { manifest, chapters, packs, confusion } = content
  const chapterKeys = new Set(manifest.chapters.map((c) => c.key))
  const manifestKeys = new Set<string>()
  for (const entry of [...manifest.chapters, ...manifest.packs]) unique('manifest.json', manifestKeys, entry.key, 'key')
  const sets = new Set<string>()
  for (const set of confusion) {
    unique('confusion.json', sets, set.key, set.key)
    for (const member of set.members) if (!chapterKeys.has(member)) add('confusion.json', set.key, 'unknown chapter key', member)
  }

  for (const chapter of chapters) {
    const file = files.get(chapter.key) ?? chapter.key
    unique(file, keys, chapter.key, 'key')
    const entry = manifest.chapters.find((c) => c.key === chapter.key)
    if (!entry) add(file, 'key', 'unknown chapter: not in the manifest', chapter.key)
    else {
      for (const field of ['title', 'cefr', 'domain'] as const) {
        if (entry[field] !== chapter[field]) add(file, field, `differs from the manifest, which says “${entry[field]}”`, chapter[field])
      }
    }
    if (chapter.reviewStatus === 'reviewed' && chapter.doubt) add(file, 'doubt', 'reviewed, although a doubt stands')
    const spokenItem = chapter.domain === 'spoken'
    const { body } = chapter
    prose(file, 'body', body)
    body.confusedWith.forEach((c, i) => {
      if (!chapterKeys.has(c.key)) add(file, `body.confusedWith.${i}`, 'unknown chapter key', c.key)
    })
    body.sections.forEach((section, i) => {
      const path = `body.sections.${i}`
      section.examples.forEach((e, j) => example(file, `${path}.examples.${j}`, e))
      const { table } = section
      table?.rows.forEach((row, r) => {
        if (row.length !== table.columns.length) add(file, `${path}.table.rows.${r}`, 'the row and the columns differ in number')
        row.forEach((cell, c) => {
          if (table.columns[c]?.lang === 'fi') check(file, `${path}.table.rows.${r}.${c}`, words(cell.replaceAll('|', '')), spokenItem)
        })
      })
    })
    exercises(file, chapter, spokenItem)
    chapter.notes.forEach((n, i) => {
      unique(file, keys, n.key, `notes.${i}.key`)
      note(file, `notes.${i} (${n.key})`, n, spokenItem)
    })
  }

  /**
   * A Finnish word is taught once (R7.2.1). `repeated-words.json` says how many items a word may have: those that were
   * here twice before Phase 7.2, since taking one away would take away what was studied on it, and words written alike.
   */
  const taught = new Map<string, string[]>()
  for (const { key, notes } of [...chapters, ...packs]) {
    notes.forEach((n, i) => {
      const word = n.lemma.toLowerCase()
      if (!n.key.startsWith('fi.') || n.kind === 'concept') return
      const before = taught.get(word) ?? []
      const may = repeated.get(word) ?? 1
      if (before.length >= may)
        add(files.get(key) ?? key, `notes.${i} (${n.key})`, `the word is already in the course as ${before.join(', ')}. If one more item is meant, repeated-words.json says so`, n.lemma)
      taught.set(word, [...before, n.key])
    })
  }

  /** One word is one item, whichever pack it stands in. *Aika* the noun and *aika* the adverb are two. */
  const entries = new Map<string, string>()
  const heads = new Map<string, string>()
  for (const pack of packs) {
    const file = files.get(pack.key) ?? pack.key
    unique(file, keys, pack.key, 'key')
    const entry = manifest.packs.find((p) => p.key === pack.key)
    if (!entry) add(file, 'key', 'unknown pack: not in the manifest', pack.key)
    else {
      for (const field of ['title', 'track'] as const) {
        if (entry[field] !== pack[field]) add(file, field, `differs from the manifest, which says “${entry[field]}”`, pack[field])
      }
    }
    if (pack.track === 'fi') prose(file, 'intro', pack.intro)
    pack.notes.forEach((n, i) => {
      unique(file, keys, n.key, `notes.${i}.key`)
      const word = `${pack.track} ${n.lemma.toLowerCase()} (${(n.pos ?? n.kind).split(',')[0]})`
      const other = entries.get(word)
      if (pack.track === 'en') {
        const head = headword(n.lemma)
        const same = heads.get(head)
        if (same && !other) add(file, `notes.${i} (${n.key})`, `the same English headword is already in the packs as ${same}`, n.lemma)
        else if (!same) heads.set(head, n.key)
      }
      const { currency, checkedAt, region, rudeness, register } = n.detail
      if ((currency === undefined) !== (checkedAt === undefined)) add(file, `notes.${i} (${n.key})`, '"currency:" and "checked:" go together', n.lemma)
      if (/\bslang\b/iu.test(register ?? '') && (region === undefined || rudeness === undefined)) add(file, `notes.${i} (${n.key})`, 'slang needs "region:" and "rudeness:"', n.lemma)
      if (other) add(file, `notes.${i} (${n.key})`, `the same word is already in the packs as ${other}`, n.lemma)
      else entries.set(word, n.key)
      note(file, `notes.${i} (${n.key})`, n, pack.key === 'fi.pack.spoken')
    })
  }

  for (const entry of manifest.chapters) {
    if (!chapters.some((c) => c.key === entry.key)) pending.push(`chapter not written: ${entry.key}`)
  }
  for (const entry of manifest.packs) {
    const count = packs.find((p) => p.key === entry.key)?.notes.length ?? 0
    if (count < entry.items) pending.push(`pack ${entry.key}: ${count} of ${entry.items} items`)
  }
  if (options.complete) for (const item of pending) add('manifest.json', '', item)

  return { problems, pending, unused: exceptions.filter((_, i) => !used.has(i)).map((e) => e.word) }
}

export const describe = (f: Finding) => `${f.file}${f.path ? ` ${f.path}` : ''}${f.word ? `: “${f.word}”` : ''}: ${f.message}`

async function main(args: string[]) {
  const at = args.indexOf('--dir')
  const dir = resolve(at >= 0 ? (args[at + 1] ?? '') : 'src/content')
  const complete = args.includes('--complete')
  const only = args.flatMap((arg, i) => (args[i - 1] === '--only' ? [arg] : []))
  const pictures = readPictures('src/pictures', readFileSync('src/styles/tokens.css', 'utf8'))
  const checked = validateContent(dir, await loadAnalyzer(), { complete, pictures: pictures.names, pictureWords: pictures.words })
  const all = { ...checked, problems: [...pictures.problems, ...checked.problems] }
  const { pending, unused } = only.length > 0 ? { pending: [], unused: [] } : all
  const problems = only.length > 0 ? all.problems.filter((p) => only.some((o) => p.file.includes(o))) : all.problems
  for (const problem of problems) console.error(describe(problem))
  if (!complete && pending.length > 0) console.log(`Not written yet (fails with --complete):\n  ${pending.join('\n  ')}`)
  if (unused.length > 0) console.log(`Exceptions that nothing needs: ${unused.join(', ')}`)
  console.log(problems.length === 0 ? 'Content check passed.' : `Content check failed: ${problems.length} problem(s).`)
  process.exitCode = problems.length === 0 ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
