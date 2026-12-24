/**
 * Turns the course as it is written (`curriculum/`, a compact text format described in
 * docs/content-guide.md) into the files the app loads (`src/content`). What can be worked out is not
 * written down: the grammar of an answer comes from the analyser, and a card's example from its note.
 *
 *   tsx scripts/compose-content.ts [--check] [part of a path ...]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { z } from 'zod'
import { loadAnalyzer, type FinnishAnalyzer } from '../src/lib/nlp/finnish-analyzer'
import type { CardAnswer, CardPrompt, Example, Mode, RuleNote, Turn } from '../src/lib/shared/card'
import { Chapter, ContentNote, Manifest, Pack, type ReferenceTable } from '../src/lib/shared/content'
import type { BuildExercise, Exercise, GapExercise } from '../src/lib/shared/practice'
import { CHAPTER_TEXT, parseReadingLog, readersOf, staleLines, type Reader } from './reading-log'

type Note = z.input<typeof ContentNote>
type Card = Note['cards'][number]
type Features = Record<string, string>

export class ComposeError extends Error {}
const SOURCE = { source: 'Written for Vire', licence: 'Vire original content' }

/** The readers of an item, or with null of the chapter's own text (reading-log.ts). */
export type ReadersOf = (slug: string | null) => ReadonlySet<Reader>
const NOBODY: ReadersOf = () => new Set()
/** What only a second AI has read since Phase 7.2 is not reviewed (R7.2.4). Without a doubt it is just unread. */
const statusOf = (readers: ReadonlySet<Reader>, doubt: string | null) =>
  ({ reviewStatus: doubt === null && (readers.has('person') || readers.has('early-ai')) ? 'reviewed' : 'needs-review', doubt }) as const

const fields = (text: string) => text.split(/\s\|(?:\s|$)/u).map((part) => part.trim())
const orNull = (text: string | undefined) => (text === undefined || text === '' || text === '-' ? null : text)
const pairs = (text: string) =>
  text.split(/;\s+/u).map((part) => {
    const at = part.indexOf(' = ')
    if (at < 0) throw new ComposeError(`expected "a = b" in "${part}"`)
    return [part.slice(0, at).trim(), part.slice(at + 3).trim()] as const
  })

/* ---------------------------------------------------------------- what the analyser fills in */

const CASES: Record<string, string> = {
  nimento: 'basic form', omanto: 'genitive', osanto: 'partitive', olento: 'essive', tulento: 'translative', kohdanto: 'accusative', sisaolento: 'inessive', sisaeronto: 'elative', sisatulento: 'illative',
  ulkoolento: 'adessive', ulkoeronto: 'ablative', ulkotulento: 'allative', vajanto: 'abessive', seuranto: 'comitative', keinonto: 'instructive', kerrontosti: 'adverb in *-sti*',
}
const PERSONS: Record<string, string> = { '1 singular': 'I', '2 singular': 'you', '3 singular': 'he or she', '1 plural': 'we', '2 plural': 'you, plural', '3 plural': 'they' }
const TENSES: Record<string, string> = { present_simple: 'present', past_imperfective: 'past' }

/** The part of an analysis that an answer has to match. */
export function wantedFeatures(f: Features): Features {
  const names = f.PARTICIPLE
    ? ['PARTICIPLE', 'SIJAMUOTO', 'NUMBER']
    : f.PERSON
      ? ['PERSON', ...(f.PERSON === '4' ? [] : ['NUMBER']), 'TENSE', ...(f.MOOD && f.MOOD !== 'indicative' ? ['MOOD'] : [])]
      : f.CLASS === 'teonsana' || f.MOOD
        ? ['MOOD', 'TENSE', 'NEGATIVE', 'SIJAMUOTO']
        : ['SIJAMUOTO', 'NUMBER', ...(f.COMPARISON && f.COMPARISON !== 'positive' ? ['COMPARISON'] : [])]
  return Object.fromEntries([...names, 'POSSESSIVE', 'KYSYMYSLIITE', 'FOCUS', 'CLITIC'].flatMap((n) => (f[n] === undefined ? [] : [[n, f[n]]])))
}

const describe = (f: Features) =>
  [
    f.NEGATIVE === 'both' && !f.PERSON && f.MOOD !== 'A-infinitive' && 'form after the negative verb',
    f.PERSON === '4' ? 'passive' : f.PERSON && PERSONS[`${f.PERSON} ${f.NUMBER}`],
    TENSES[f.TENSE ?? ''],
    f.MOOD !== 'indicative' ? f.MOOD : undefined,
    f.PARTICIPLE && 'participle',
    CASES[f.SIJAMUOTO ?? ''],
    f.SIJAMUOTO && f.NUMBER === 'plural' ? 'plural' : undefined,
    f.COMPARISON && f.COMPARISON !== 'positive' ? f.COMPARISON : undefined,
    f.POSSESSIVE && 'possessive',
    f.CLITIC && `*-${f.CLITIC}*`,
  ].filter(Boolean).join(', ')

/**
 * The *mene* of *en mene*. The analyser reads it as an imperative as well, and *uskoisi* as a third
 * person, which is not what it is after the negative verb.
 */
function negated(analyzer: FinnishAnalyzer, text: string, form: string, lemma: string): Features | null {
  if (!/(?:^|\s)(?:en|et|ei|emme|ette|eivät|älä)\s[^,]*___/iu.test(text)) return null
  const reading = analyzer.analyse(form).find((a) => a.lemma === lemma && a.features.NEGATIVE === 'both' && ['imperative', 'conditional', 'indicative'].includes(a.features.MOOD ?? ''))
  if (!reading) return null
  return { NEGATIVE: 'both', ...(reading.features.MOOD === 'conditional' ? { MOOD: 'conditional' } : { TENSE: 'present_simple' }) }
}

const show = (f: Features) => Object.entries(f).map(([k, v]) => `${k}=${v}`).join(' ')

function grammar(analyzer: FinnishAnalyzer, form: string, lemma: string, is: string[]): Features {
  const found = new Map<string, Features>()
  const readings = [...analyzer.analyse(form), ...analyzer.analyse(form.toLowerCase())]
  for (const a of readings) {
    if (a.lemma !== lemma) continue
    const wanted = wantedFeatures(a.features)
    if (is.every((value) => Object.values(wanted).includes(value))) found.set(show(wanted), wanted)
  }
  const [first] = found.values()
  if (found.size === 1 && first) return first
  if (found.size > 1) throw new ComposeError(`"${form}" can be read in ${found.size} ways; choose with "is:" and a value only one of them has:\n      ${[...found.keys()].join('\n      ')}`)
  const lemmas = [...new Set(readings.map((a) => a.lemma))].join(', ')
  throw new ComposeError(`the analyser does not read "${form}" as ${lemma}${is.length ? ` ${is.join(' ')}` : ''} (it knows it as: ${lemmas || 'nothing'}); set "lemma:", or "features: none" if it cannot be read`)
}

/* ---------------------------------------------------------------- reading the format */

type Line = { n: number; head: string; rest: string }

/** `head: rest`, one thing to a line. Empty lines and lines that start with `//` are skipped. */
function lines(source: string): Line[] {
  const out: Line[] = []
  source.normalize('NFC').split('\n').forEach((raw, i) => {
    const line = raw.trim()
    if (line === '' || line.startsWith('//')) return
    const sign = /^(==|#|>|\|)\s*(.*)$/u.exec(line)
    if (sign) return void out.push({ n: i + 1, head: sign[1] ?? '', rest: sign[2] ?? '' })
    const named = /^([a-z-]+):(?:\s+(.*))?$/u.exec(line)
    out.push(named ? { n: i + 1, head: named[1] ?? '', rest: named[2] ?? '' } : { n: i + 1, head: '', rest: line })
  })
  return out
}

function example(rest: string): Example {
  const [standard = '', spoken, gloss, regional] = fields(rest)
  // `~ Se tulee postissa.`: said in other words, not the same words as spoken.
  if (spoken?.startsWith('~')) return { standard, spoken: spoken.slice(1).trim(), reworded: true, regional: orNull(regional), gloss: orNull(gloss) }
  return { standard, spoken: orNull(spoken), regional: orNull(regional), gloss: orNull(gloss) }
}

const flat = (text: string) => text.replace(/[.,;:!?…"“”]/gu, ' ').replace(/\s+/gu, ' ').trim().toLowerCase()

/** The optional lines of an English note, and the fields they fill. */
const ENGLISH = {
  region: 'region', rudeness: 'rudeness', currency: 'currency', checked: 'checkedAt', tier: 'tier', tone: 'emotionalTone',
  boundary: 'registerBoundary', neutral: 'neutralEquivalent', literal: 'literalMeaning', origin: 'origin',
} as const

type DraftCard = { mode: Mode; /** Written `> talk`. */ talk: boolean; parts: string[]; line: number; own: Line[] }

const answers = (text: string | undefined) => (text ?? '').split(' / ').map((a) => a.trim()).filter((a) => a !== '')

function ruleNote(draft: DraftCard): RuleNote | null {
  const rule = draft.own.find((l) => l.head === 'rule')?.rest
  const vs = draft.own.find((l) => l.head === 'vs')?.rest
  if (!rule) {
    if (vs) throw new ComposeError('"vs:" needs a "rule:"')
    return null
  }
  const [a = '', aGloss, b = '', bGloss, remark] = vs ? fields(vs) : []
  return { text: rule, contrast: vs ? { a, aGloss: orNull(aGloss), b, bGloss: orNull(bGloss), ...(remark === 'remark' ? { remark: true } : {}) } : null }
}

const rejected = (draft: DraftCard) =>
  draft.own.filter((l) => l.head === 'no').map((l) => {
    const at = l.rest.indexOf(' = ')
    if (at < 0) throw new ComposeError(`line ${l.n}: "no:" needs "form = reason"`)
    return { text: l.rest.slice(0, at).trim(), reason: l.rest.slice(at + 3).trim() }
  })

function only(draft: DraftCard, names: string[]) {
  for (const l of draft.own) if (!names.includes(l.head)) throw new ComposeError(`line ${l.n}: "${l.head}:" does not belong to a ${draft.mode} card`)
}

const INSTRUCTIONS = { spoken: 'Say it as you would in everyday speech', standard: 'Write it in standard Finnish' } as const

/** `> register | sentence shown | answer`, `to:` the register asked for. The pair is an example of the note. */
function registerCard(draft: DraftCard, note: { examples: Example[] }, fi: boolean): Card {
  only(draft, ['to', 'instruction', 'no', 'rule', 'vs', 'form'])
  if (!fi) throw new ComposeError('a register card is for Finnish')
  const get = (name: string) => draft.own.find((l) => l.head === name)?.rest
  const to = get('to')
  if (to !== 'spoken' && to !== 'standard') throw new ComposeError('a register card needs "to: spoken" or "to: standard"')
  const text = orNull(draft.parts[0])
  const accept = answers(draft.parts[1])
  const display = accept[0]
  if (text === null || display === undefined) throw new ComposeError('a register card needs the sentence shown and its answer')
  const [from, into] = to === 'spoken' ? (['standard', 'spoken'] as const) : (['spoken', 'standard'] as const)
  const match = note.examples.find((e) => !e.reworded && flat(e[from] ?? '') === flat(text) && flat(e[into] ?? '') === flat(display))
  if (!match) throw new ComposeError(`no example of the note pairs "${text}" with "${display}" (a line marked ~ does not count)`)
  if (flat(match.standard) === flat(match.spoken ?? '')) throw new ComposeError(`"${text}" is the same in both registers`)
  if (match.gloss === null) throw new ComposeError(`the example "${match.standard}" needs its English`)
  return {
    mode: 'register',
    prompt: { lang: 'fi', instruction: get('instruction') ?? INSTRUCTIONS[to], text, cue: null, gloss: match.gloss },
    answer: {
      lang: 'fi', display, register: to, accept, reject: rejected(draft),
      lemma: null, features: null, form: orNull(get('form')), note: ruleNote(draft), examples: [match],
    },
  }
}

/** `> upgrade | weak sentence | model / model`: many answers can be right, so the user compares (REQ-006). */
function upgradeCard(draft: DraftCard, note: { examples: Example[] }, fi: boolean): Card {
  only(draft, ['instruction', 'rule', 'vs', 'ex'])
  if (fi) throw new ComposeError('an upgrade card is for English')
  const text = orNull(draft.parts[0])
  const accept = answers(draft.parts[1])
  const display = accept[0]
  const instruction = draft.own.find((l) => l.head === 'instruction')?.rest
  const note_ = ruleNote(draft)
  if (text === null || display === undefined || accept.length < 2 || accept.length > 4) throw new ComposeError('an upgrade card needs a sentence and 2 to 4 model answers')
  if (!instruction) throw new ComposeError('an upgrade card needs an "instruction:" that names the aim')
  if (!note_) throw new ComposeError('an upgrade card needs a "rule:" for what the better version does')
  const own = draft.own.filter((l) => l.head === 'ex').map((l) => example(l.rest))
  return {
    mode: 'upgrade',
    prompt: { lang: 'en', instruction, text, cue: null, gloss: null },
    answer: { lang: 'en', display, accept, reject: [], lemma: null, features: null, form: null, note: note_, examples: own.length > 0 ? own : note.examples.slice(0, 1) },
  }
}

/**
 * `> talk | 2 | Say your name`: the note's second turn, which is the learner's, is left open (REQ-034). Its line is the
 * first of the good answers, and `say:` adds others. The learner compares and grades, so it is an upgrade card in Finnish.
 */
function talkCard(draft: DraftCard, dialogue: Turn[] | null): Card {
  only(draft, ['say', 'rule', 'vs'])
  if (!dialogue) throw new ComposeError('a talk card needs the lines "they:" and "you:" in its note')
  const at = Number(draft.parts[0]) - 1
  const open = dialogue[at]
  if (open?.who !== 'you') throw new ComposeError(`turn "${draft.parts[0]}" is not one of the learner’s`)
  const text = orNull(draft.parts[1])
  if (text === null) throw new ComposeError('a talk card says in English what the learner wants to say')
  const { standard, spoken, regional, gloss, reworded } = open
  const models: Example[] = [{ standard, spoken, regional, gloss, ...(reworded ? { reworded } : {}) }, ...draft.own.filter((l) => l.head === 'say').map((l) => example(l.rest))]
  if (models.length < 2 || models.length > 4) throw new ComposeError('a talk card needs 1 to 3 other good answers, each on a line "say:"')
  const accept = models.map((m) => m.spoken ?? m.standard)
  return {
    mode: 'upgrade',
    prompt: { lang: 'en', instruction: at === 0 ? 'You start the conversation' : 'Answer in the conversation', text, cue: null, gloss: null, turns: dialogue.slice(0, at) },
    answer: {
      lang: 'fi', display: accept[0] ?? '', register: 'spoken', accept, reject: [], lemma: null, features: null, form: null,
      note: ruleNote(draft), examples: models, turns: dialogue.slice(at + 1),
    },
  }
}

let shows: Map<string, string> | undefined
/** The picture that a card asks with, and what a screen reader says for it (REQ-029). */
function pictured(name: string | undefined): CardPrompt['picture'] {
  if (!name) return undefined
  shows ??= new Map((JSON.parse(readFileSync('src/pictures/pictures.json', 'utf8')) as { name: string; description: string }[]).map((p) => [p.name, p.description]))
  const alt = shows.get(name)
  if (alt === undefined) throw new ComposeError(`there is no picture called ${name}`)
  return { name, alt }
}

function card(draft: DraftCard, note: { lemma: string; kind: string; examples: Example[]; dialogue: Turn[] | null }, fi: boolean, analyzer: FinnishAnalyzer): Card {
  const { mode, parts } = draft
  if (draft.talk) return talkCard(draft, note.dialogue)
  if (mode === 'register') return registerCard(draft, note, fi)
  if (mode === 'upgrade') return upgradeCard(draft, note, fi)
  const get = (name: string) => draft.own.find((l) => l.head === name)?.rest
  const known = new Set(['no', 'rule', 'vs', 'form', 'lemma', 'features', 'is', 'instruction', 'ex', 'reg', 'options', 'lang', 'to', 'picture', 'audio'])
  for (const l of draft.own) if (!known.has(l.head)) throw new ComposeError(`line ${l.n}: "${l.head}:" does not belong to a card`)

  const picture = pictured(get('picture'))
  if (picture && (!fi || mode !== 'typed')) throw new ComposeError('only a typed Finnish card can ask with a picture')
  const audio = orNull(get('audio'))
  if (audio && mode !== 'listen') throw new ComposeError('only a listen card can have "audio:"')
  const text = orNull(parts[0]) ?? note.lemma
  const accept = (parts[1] ?? '').split(' / ').map((a) => a.trim()).filter((a) => a !== '')
  const display = accept[0]
  if (display === undefined) throw new ComposeError('the card has no answer')
  const cue = mode === 'typed' ? orNull(parts[2]) ?? (picture ? `${display.slice(0, 1)}…` : null) : null
  const givenGloss = orNull(parts[mode === 'typed' ? 3 : 2])

  const own = draft.own.filter((l) => l.head === 'ex').map((l) => example(l.rest))
  const filled = accept.map((a) => flat(text.replace('___', a)))
  const isIt = (e: Example) => [e.standard, e.spoken].some((s) => s !== null && filled.includes(flat(s)))
  const match = own.find(isIt) ?? note.examples.find(isIt)
  if (own.length === 0 && mode === 'typed' && text.includes('___') && !match && !picture) {
    throw new ComposeError(`no example says "${text.replace('___', display)}"; add it to the note or to the card with "ex:"`)
  }
  const examples = own.length > 0 ? own : match ? [match] : note.examples.slice(0, 1)

  const track = fi ? 'fi' : 'en'
  const promptLang = (get('lang') ?? track) as 'fi' | 'en'
  const answerLang = (get('to') ?? (fi && mode === 'flip' ? 'en' : track)) as 'fi' | 'en'
  const spoken = get('reg') === 'spoken'

  let lemma: string | null = null
  let features: Features | null = null
  const written = get('features')
  if (written && written !== 'none') {
    lemma = get('lemma') ?? note.lemma
    features = Object.fromEntries(written.split(' ').map((p) => p.split('=') as [string, string]))
  } else if (fi && mode === 'typed' && !spoken && written !== 'none' && !display.includes(' ')) {
    lemma = get('lemma') ?? (cue ? (cue.split(/[,;]/u)[0] ?? cue).trim() : note.lemma)
    if (/[\s…]/u.test(lemma)) lemma = note.lemma
    features = negated(analyzer, text, display, lemma) ?? grammar(analyzer, display, lemma, (get('is') ?? '').split(' ').filter(Boolean))
  }

  const note_ = ruleNote(draft)

  const instruction =
    get('instruction') ??
    (picture
      ? 'Name what the picture shows'
      : mode === 'typed'
      ? spoken ? 'Type the spoken form' : 'Type the missing form'
      : mode === 'listen'
        ? audio ? 'Listen, and choose what you hear' : 'Listen, and choose the word you hear'
        : text === note.lemma ? 'What does this mean, and how is it used?' : 'What does this mean?')
  const options = get('options')?.split(/;\s+/u)
  // A decide or listen card carries its gloss only when written: it could give the answer away.
  const gloss = givenGloss ?? (mode === 'typed' ? (match?.gloss ?? null) : null)
  const form = get('form')
  const answer: CardAnswer = {
    lang: answerLang,
    display,
    ...(spoken ? { register: 'spoken' as const } : {}),
    accept,
    reject: rejected(draft),
    lemma,
    features,
    form: form !== undefined ? orNull(form) : features && lemma ? [`*${lemma}*`, describe(features)].filter(Boolean).join(', ') : null,
    note: note_,
    examples,
  }
  return { mode, prompt: { lang: promptLang, instruction, text, cue, gloss, ...(options ? { options } : {}), ...(picture ? { picture } : {}), ...(audio ? { audio } : {}) }, answer }
}

function notes(all: Line[], prefix: string, readers: ReadersOf, analyzer: FinnishAnalyzer, errors: string[]): Note[] {
  const fi = prefix.startsWith('fi.')
  const out: Note[] = []
  for (let i = 0; i < all.length; i++) {
    const start = all[i]
    if (start?.head !== '#') continue
    let end = i + 1
    while (end < all.length && all[end]?.head !== '#') end++
    const body = all.slice(i + 1, end)
    const firstCard = body.findIndex((l) => l.head === '>')
    const own = firstCard < 0 ? body : body.slice(0, firstCard)
    try {
      const [slug = '', lemma = '', kind = '', pos, cefr = '', gloss] = fields(start.rest)
      const known = new Set(['nuance', 'spoken', 'forms', 'ex', 'strength', 'register', 'collocations', 'near', 'doubt', 'picture', 'pron', 'ipa', 'spoken-pron', ...(fi ? ['they', 'you'] : Object.keys(ENGLISH))])
      for (const l of own) if (!known.has(l.head)) throw new ComposeError(`line ${l.n}: "${l.head}:" does not belong to a note`)
      const get = (name: string) => own.find((l) => l.head === name)?.rest
      const examples = own.filter((l) => l.head === 'ex').map((l) => example(l.rest))
      const turns = own.flatMap((l): Turn[] => (l.head === 'they' || l.head === 'you' ? [{ ...example(l.rest), who: l.head }] : []))
      const dialogue = turns.length > 0 ? turns : null
      const cards: Card[] = []
      const drafts: DraftCard[] = []
      for (const l of firstCard < 0 ? [] : body.slice(firstCard)) {
        if (l.head === '>') {
          const [mode = '', ...parts] = fields(l.rest)
          drafts.push({ mode: mode === 'talk' ? 'upgrade' : (mode as Mode), talk: mode === 'talk', parts, line: l.n, own: [] })
        } else drafts.at(-1)?.own.push(l)
      }
      // Cards added later go last, so that the places of the earlier ones, which hold their schedules, stay.
      const late = (d: DraftCard) => d.mode === 'register' || d.mode === 'upgrade'
      const firstLate = drafts.findIndex(late)
      const early = firstLate < 0 ? undefined : drafts.slice(firstLate).find((d) => !late(d))
      if (early) throw new ComposeError(`line ${early.line}: register and upgrade cards go last in their note`)
      for (const draft of drafts) {
        // `> flip` alone asks what the word means.
        if (draft.mode === 'flip' && draft.parts.length === 0 && gloss) draft.parts = [lemma, gloss]
        try {
          cards.push(card(draft, { lemma, kind, examples, dialogue }, fi, analyzer))
        } catch (error) {
          errors.push(`line ${draft.line}, ${slug}: ${error instanceof ComposeError ? error.message : String(error)}`)
        }
      }
      if (drafts.length === 0) throw new ComposeError('the note has no cards')
      if (cards.length === 0) continue
      const doubt = orNull(get('doubt'))
      const spoken = get('spoken')
      const pronRespelling = orNull(get('pron'))
      const pronIpa = orNull(get('ipa'))
      const pronSpoken = orNull(get('spoken-pron'))
      if ((pronIpa || pronSpoken) && !pronRespelling) throw new ComposeError('"ipa:" or "spoken-pron:" requires "pron:"')
      const pronunciation = pronRespelling
        ? {
            respelling: pronRespelling,
            ...(pronIpa ? { ipa: pronIpa } : {}),
            ...(pronSpoken ? { spokenRespelling: pronSpoken } : {}),
          }
        : undefined
      const made = {
        key: `${prefix}.${slug}`,
        kind,
        lemma,
        pos: orNull(pos),
        cefr,
        gloss: orNull(gloss),
        detail: {
          nuance: orNull(get('nuance')),
          spoken: spoken !== undefined ? orNull(spoken) : fi && kind !== 'concept' ? lemma : null,
          forms: get('forms') ? pairs(get('forms') ?? '').map(([label, form]) => ({ label, form })) : [],
          examples,
          strength: orNull(get('strength')),
          register: orNull(get('register')),
          collocations: get('collocations')?.split(/;\s+/u) ?? [],
          near: own.filter((l) => l.head === 'near').flatMap((l) => {
            const at = l.rest.indexOf(' = ')
            if (at < 0) throw new ComposeError(`line ${l.n}: "near:" needs "word = difference"`)
            return [{ text: l.rest.slice(0, at).trim(), difference: l.rest.slice(at + 3).trim() }]
          }),
          ...(get('picture') ? { picture: get('picture') } : {}),
          ...(dialogue ? { dialogue } : {}),
          ...(readers(slug).has('person') ? { readBy: 'person' as const } : {}),
          ...Object.fromEntries(
            Object.entries(ENGLISH).flatMap(([name, field]) => {
              const value = orNull(get(name))
              return value === null ? [] : [[field, field === 'tier' ? Number(value) : value]]
            }),
          ),
          ...(pronunciation ? { pronunciation } : {}),
        },
        cards,
        ...SOURCE,
        ...statusOf(readers(slug), doubt),
      }
      const parsed = ContentNote.safeParse(made)
      if (parsed.success) out.push(made as Note)
      else for (const issue of parsed.error.issues) errors.push(`line ${start.n}, ${slug}: ${issue.path.join('.')}: ${issue.message}`)
    } catch (error) {
      errors.push(`line ${start.n}: ${error instanceof ComposeError ? error.message : String(error)}`)
    }
  }
  return out
}

/* ---------------------------------------------------------------- exercises inside a chapter */

const EXERCISES = ['try', 'more', 'build']
type DraftExercise = { kind: string; line: Line; own: Line[] }

/** `try: slug | Eilen ___ töihin. | menin | mennä | Yesterday I went to work.` Written like a typed card. */
function gapExercise({ kind, line, own }: DraftExercise, analyzer: FinnishAnalyzer): Omit<GapExercise, 'readBy'> {
  const [slug = '', text = '', answer = '', cue = '', gloss = ''] = fields(line.rest)
  if (!text.includes('___') || orNull(cue) === null || orNull(gloss) === null) throw new ComposeError('needs a sentence with ___, an answer, a cue and what it means')
  const filled = text.replace('___', answers(answer)[0] ?? '')
  const examples = [{ standard: `${filled.charAt(0).toUpperCase()}${filled.slice(1)}`, spoken: null, regional: null, gloss }]
  const made = card({ mode: 'typed', talk: false, parts: [text, answer, cue, gloss], line: line.n, own }, { lemma: cue, kind: 'sentence', examples, dialogue: null }, true, analyzer)
  if (!made.answer.note) throw new ComposeError('needs a "rule:"')
  return { kind: kind as GapExercise['kind'], slug, prompt: made.prompt, answer: made.answer }
}

/** `build: slug | I’m not buying a car. | en + osta + auto > autoa`. A piece with `>` shows its base word only. */
function buildExercise({ line, own }: DraftExercise, analyzer: FinnishAnalyzer): Omit<BuildExercise, 'readBy'> {
  const [slug = '', gloss = '', written = '', end = '.'] = fields(line.rest)
  for (const l of own) if (!['also', 'not', 'no', 'lemma', 'is', 'rule'].includes(l.head)) throw new ComposeError(`line ${l.n}: "${l.head}:" does not belong to a sentence to build`)
  const split = (text: string) => text.split(' + ').map((part) => part.trim())
  // `lemma: heitä = he`, `is: autoa = osanto`, `no: auto > auton = why`: a line says which piece it is about.
  const about = (name: string, piece: string) => own.filter((l) => l.head === name).flatMap((l) => {
    const [form, value] = pairs(l.rest)[0] ?? []
    return form === piece && value !== undefined ? [value] : []
  })
  const no = own.filter((l) => l.head === 'no').map((l) => {
    const at = l.rest.indexOf(' = ')
    const [base = '', form = ''] = l.rest.slice(0, at).split(' > ')
    if (at < 0 || form === '') throw new ComposeError(`line ${l.n}: "no:" needs "base > form = reason"`)
    return { base: base.trim(), text: form.trim(), reason: l.rest.slice(at + 3).trim(), line: l.n }
  })
  const pieces = split(written).map((part) => {
    const [base = '', forms] = part.split(' > ')
    if (forms === undefined) return { text: base }
    const accept = answers(forms)
    const text = accept[0] ?? ''
    const lemma = about('lemma', text)[0] ?? base
    return { text, form: { base, accept, reject: no.filter((n) => n.base === base).map((n) => ({ text: n.text, reason: n.reason })), lemma, features: grammar(analyzer, text, lemma, about('is', text).flatMap((v) => v.split(' '))) } }
  })
  const lost = no.find((n) => !pieces.some((p) => p.form?.base === n.base))
  if (lost) throw new ComposeError(`line ${lost.line}: no piece shows "${lost.base}"`)
  if (new Set(pieces.map((p) => p.text)).size !== pieces.length) throw new ComposeError('two pieces are alike')
  const placed = (text: string, n: number) => {
    const order = split(text).map((part) => pieces.findIndex((p) => p.text === part))
    if (order.length !== pieces.length || new Set(order).size !== order.length || order.includes(-1)) throw new ComposeError(`line ${n}: not the same pieces in another order`)
    return order
  }
  const orders = [pieces.map((_, i) => i), ...own.filter((l) => l.head === 'also').map((l) => placed(l.rest, l.n))]
  // `not: puhelin + on + laukussa = what that says instead`
  const otherwise = own.filter((l) => l.head === 'not').map((l) => {
    const [order = '', reason = ''] = pairs(l.rest)[0] ?? []
    return { order: placed(order, l.n), reason }
  })
  if (new Set([...orders, ...otherwise.map((o) => o.order)].map(String)).size !== orders.length + otherwise.length) throw new ComposeError('an order is written twice')
  const rule = own.find((l) => l.head === 'rule')?.rest
  if (!rule) throw new ComposeError('needs a "rule:"')
  return { kind: 'build', slug, gloss, pieces, end: end as BuildExercise['end'], orders, ...(otherwise.length > 0 ? { otherwise } : {}), rule: { text: rule, contrast: null } }
}

type Section = { heading: string; text: string; examples: Example[]; table: ReferenceTable | null; items?: string[]; exercises?: Exercise[] }

function chapterBody(all: Line[], key: string, readers: ReadersOf, analyzer: FinnishAnalyzer) {
  const sections: Section[] = []
  const drafts: { section: Section; draft: DraftExercise }[] = []
  let idea = ''
  const confusedWith: { key: string; why: string }[] = []
  for (const l of all) {
    if (l.head === '#') break
    const section = sections.at(-1)
    if (l.head === 'idea') idea = l.rest
    else if (l.head === 'confused') {
      const [key = '', why = ''] = fields(l.rest)
      confusedWith.push({ key, why })
    } else if (l.head === '==') sections.push({ heading: l.rest, text: '', examples: [], table: null })
    // After the first exercise of a section, every line belongs to an exercise.
    else if (EXERCISES.includes(l.head) && section) drafts.push({ section, draft: { kind: l.head, line: l, own: [] } })
    else if (section && drafts.at(-1)?.section === section) drafts.at(-1)?.draft.own.push(l)
    else if (l.head === 'items' && section) section.items = l.rest.split(/\s+/u).map((slug) => `${key}.${slug}`)
    else if (l.head === '' && section) section.text = `${section.text} ${l.rest}`.trim()
    else if (l.head === 'ex' && section) section.examples.push(example(l.rest))
    else if (l.head === 'table' && section) section.table = { caption: l.rest, columns: [], rows: [] }
    else if (l.head === '|' && section?.table) {
      const cells = fields(l.rest.replace(/\s*\|$/u, ''))
      if (section.table.columns.length === 0) {
        section.table.columns = cells.map((c) => (c.endsWith(' (en)') ? { title: c.slice(0, -5), lang: 'en' } : { title: c, lang: 'fi' }))
      } else section.table.rows.push(cells)
    } else if (!['key', 'doubt', 'prefix', 'unexplained'].includes(l.head)) throw new ComposeError(`line ${l.n}: "${l.head || l.rest.slice(0, 40)}" is not expected here`)
  }
  for (const { section, draft } of drafts) {
    try {
      const made = draft.kind === 'build' ? buildExercise(draft, analyzer) : gapExercise(draft, analyzer)
      ;(section.exercises ??= []).push({ ...made, ...(readers(made.slug).has('person') ? { readBy: 'person' as const } : {}) })
    } catch (error) {
      throw new ComposeError(`line ${draft.line.n}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { idea, sections, confusedWith }
}

/* ---------------------------------------------------------------- files */

const CEFR = ['A1.1', 'A1.2', 'A1.3', 'A2.1', 'A2.2', 'B1.1', 'B1.2', 'B2.1', 'B2.2', 'C1', 'C2']

export function composeChapter(source: string, manifest: Manifest, analyzer: FinnishAnalyzer, readers: ReadersOf = NOBODY): { chapter: unknown; errors: string[] } {
  const all = lines(source)
  const errors: string[] = []
  const head = (name: string) => all.find((l) => l.head === name)?.rest
  const key = head('key') ?? ''
  const entry = manifest.chapters.find((c) => c.key === key)
  if (!entry) return { chapter: null, errors: [`"${key}" is not a chapter in the manifest`] }
  const headDoubt = orNull(all.slice(0, all.findIndex((l) => l.head === '==')).find((l) => l.head === 'doubt')?.rest)
  let body
  try {
    body = chapterBody(all, key, readers, analyzer)
  } catch (error) {
    return { chapter: null, errors: [error instanceof Error ? error.message : String(error)] }
  }
  const chapter = {
    key, domain: entry.domain, title: entry.title, cefr: entry.cefr, body, notes: notes(all, key, readers, analyzer, errors), ...SOURCE,
    ...statusOf(readers(CHAPTER_TEXT), headDoubt),
  }
  // A chapter says for every item which section explains it, or that none does, so that no mistake is left without an answer.
  const explained = new Set([...body.sections.flatMap((s) => s.items ?? []), ...(head('unexplained') ?? '').split(/\s+/u).filter(Boolean).map((slug) => `${key}.${slug}`)])
  if (explained.size > 0) for (const n of chapter.notes) if (!explained.has(n.key)) errors.push(`no "items:" line names ${n.key}; if no section explains it, "unexplained:" does`)
  if (errors.length === 0) {
    const parsed = Chapter.safeParse(chapter)
    if (!parsed.success) for (const issue of parsed.error.issues) errors.push(`${issue.path.join('.')}: ${issue.message}`)
  }
  return { chapter, errors }
}

/** A pack is one folder of files, so that several can be written at the same time. Notes are ordered by level. */
export function composePack(sources: { name: string; text: string; readers?: ReadersOf }[], manifest: Manifest, analyzer: FinnishAnalyzer): { pack: unknown; errors: string[] } {
  const errors: string[] = []
  const all: Note[] = []
  let key = ''
  let intro = ''
  for (const source of sources) {
    const parsed = lines(source.text)
    const head = (name: string) => parsed.find((l) => l.head === name)?.rest
    key ||= head('key') ?? ''
    intro ||= head('intro') ?? ''
    const own: string[] = []
    if (head('read') !== undefined) own.push('"read:" is no longer used; readings go in curriculum/reading-log.txt')
    all.push(...notes(parsed, head('prefix') ?? key, source.readers ?? NOBODY, analyzer, own))
    errors.push(...own.map((e) => `${source.name}: ${e}`))
  }
  const entry = manifest.packs.find((p) => p.key === key)
  if (!entry) return { pack: null, errors: [`"${key}" is not a pack in the manifest`] }
  all.sort((a, b) => CEFR.indexOf(a.cefr) - CEFR.indexOf(b.cefr))
  const pack = { key, track: entry.track, title: entry.title, intro, notes: all }
  if (errors.length === 0) {
    const parsed = Pack.safeParse(pack)
    if (!parsed.success) for (const issue of parsed.error.issues) errors.push(`${issue.path.join('.')}: ${issue.message}`)
  }
  return { pack, errors }
}

function main(args: string[], analyzer: FinnishAnalyzer) {
  const check = args.includes('--check')
  const only = args.filter((a) => !a.startsWith('--'))
  const from = resolve('curriculum')
  const to = resolve('src/content')
  const manifest = Manifest.parse(JSON.parse(readFileSync(join(to, 'manifest.json'), 'utf8')))
  const { log, errors: logErrors } = parseReadingLog(readFileSync(join(from, 'reading-log.txt'), 'utf8'))
  const readersIn = (file: string): ReadersOf => (slug) => readersOf(log, file, slug)
  const written = readdirSync(from, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.txt') && f !== 'reading-log.txt')
  logErrors.push(...staleLines(log, new Map(written.map((f) => [f.slice(0, -4), new Set(lines(readFileSync(join(from, f), 'utf8')).flatMap((l) => (l.head === '#' || EXERCISES.includes(l.head) ? [fields(l.rest)[0] ?? ''] : [])))]))))
  if (logErrors.length > 0) {
    console.error(`reading-log.txt: ${logErrors.length} problem(s), nothing written\n  ${logErrors.join('\n  ')}`)
    process.exitCode = 1
    return
  }
  let failed = 0
  const finish = (name: string, value: unknown, errors: string[]) => {
    if (errors.length > 0) {
      failed++
      console.error(`${name}: ${errors.length} problem(s), not written\n  ${errors.join('\n  ')}`)
      return
    }
    const file = join(to, `${name}.json`)
    const text = `${JSON.stringify(value, null, 2)}\n`
    if (existsSync(file) && readFileSync(file, 'utf8') === text) return
    if (check) {
      failed++
      console.error(`${name}: src/content is not what curriculum/ makes. Run pnpm content:compose.`)
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    // Another writer may be reading the folder, so the file appears whole or not at all.
    writeFileSync(`${file}.${process.pid}.tmp`, text)
    renameSync(`${file}.${process.pid}.tmp`, file)
    console.log(`wrote ${name}`)
  }
  const wanted = (name: string) => only.length === 0 || only.some((o) => name.includes(o))
  for (const name of readdirSync(join(from, 'chapters'), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.txt')).sort()) {
    const path = `chapters/${name.slice(0, -4)}`
    if (!wanted(path)) continue
    const { chapter, errors } = composeChapter(readFileSync(join(from, 'chapters', name), 'utf8'), manifest, analyzer, readersIn(path))
    finish(path, chapter, errors)
  }
  for (const folder of readdirSync(join(from, 'packs')).sort()) {
    const parts = readdirSync(join(from, 'packs', folder)).filter((f) => f.endsWith('.txt')).sort()
    if (parts.length === 0 || !wanted(`packs/${folder}`)) continue
    const { pack, errors } = composePack(parts.map((p) => ({ name: p, text: readFileSync(join(from, 'packs', folder, p), 'utf8'), readers: readersIn(`packs/${folder}/${p.slice(0, -4)}`) })), manifest, analyzer)
    finish(`packs/${folder}`, pack, errors)
  }
  process.exitCode = failed > 0 ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2), await loadAnalyzer())
