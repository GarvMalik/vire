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
import type { CardAnswer, Example, Mode, RuleNote } from '../src/lib/shared/card'
import { Chapter, ContentNote, Manifest, Pack, type ReferenceTable } from '../src/lib/shared/content'

type Note = z.input<typeof ContentNote>
type Card = Note['cards'][number]
type Features = Record<string, string>

export class ComposeError extends Error {}
const SOURCE = { source: 'Written for Vire', licence: 'Vire original content' }
const UNREAD = 'Not yet read by a second reader.'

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

type DraftCard = { mode: Mode; parts: string[]; line: number; own: Line[] }

function card(draft: DraftCard, note: { lemma: string; kind: string; examples: Example[] }, fi: boolean, analyzer: FinnishAnalyzer): Card {
  const { mode, parts } = draft
  const get = (name: string) => draft.own.find((l) => l.head === name)?.rest
  const known = new Set(['no', 'rule', 'vs', 'form', 'lemma', 'features', 'is', 'instruction', 'ex', 'reg', 'options', 'lang', 'to'])
  for (const l of draft.own) if (!known.has(l.head)) throw new ComposeError(`line ${l.n}: "${l.head}:" does not belong to a card`)

  const text = orNull(parts[0]) ?? note.lemma
  const accept = (parts[1] ?? '').split(' / ').map((a) => a.trim()).filter((a) => a !== '')
  const display = accept[0]
  if (display === undefined) throw new ComposeError('the card has no answer')
  const cue = mode === 'typed' ? orNull(parts[2]) : null
  const givenGloss = orNull(parts[mode === 'typed' ? 3 : 2])

  const own = draft.own.filter((l) => l.head === 'ex').map((l) => example(l.rest))
  const filled = accept.map((a) => flat(text.replace('___', a)))
  const isIt = (e: Example) => [e.standard, e.spoken].some((s) => s !== null && filled.includes(flat(s)))
  const match = own.find(isIt) ?? note.examples.find(isIt)
  if (own.length === 0 && mode === 'typed' && text.includes('___') && !match) {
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

  const rule = get('rule')
  const vs = get('vs')
  let note_: RuleNote | null = null
  if (rule) {
    const [a = '', aGloss, b = '', bGloss, remark] = vs ? fields(vs) : []
    note_ = { text: rule, contrast: vs ? { a, aGloss: orNull(aGloss), b, bGloss: orNull(bGloss), ...(remark === 'remark' ? { remark: true } : {}) } : null }
  } else if (vs) throw new ComposeError('"vs:" needs a "rule:"')

  const instruction =
    get('instruction') ??
    (mode === 'typed'
      ? spoken ? 'Type the spoken form' : 'Type the missing form'
      : mode === 'listen'
        ? 'Listen, and choose the word you hear'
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
    reject: draft.own.filter((l) => l.head === 'no').map((l) => {
      const at = l.rest.indexOf(' = ')
      if (at < 0) throw new ComposeError(`line ${l.n}: "no:" needs "form = reason"`)
      return { text: l.rest.slice(0, at).trim(), reason: l.rest.slice(at + 3).trim() }
    }),
    lemma,
    features,
    form: form !== undefined ? orNull(form) : features && lemma ? [`*${lemma}*`, describe(features)].filter(Boolean).join(', ') : null,
    note: note_,
    examples,
  }
  return { mode, prompt: { lang: promptLang, instruction, text, cue, gloss, ...(options ? { options } : {}) }, answer }
}

function notes(all: Line[], prefix: string, read: boolean, analyzer: FinnishAnalyzer, errors: string[]): Note[] {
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
      const known = new Set(['nuance', 'spoken', 'forms', 'ex', 'strength', 'register', 'collocations', 'near', 'doubt'])
      for (const l of own) if (!known.has(l.head)) throw new ComposeError(`line ${l.n}: "${l.head}:" does not belong to a note`)
      const get = (name: string) => own.find((l) => l.head === name)?.rest
      const examples = own.filter((l) => l.head === 'ex').map((l) => example(l.rest))
      const cards: Card[] = []
      const drafts: DraftCard[] = []
      for (const l of firstCard < 0 ? [] : body.slice(firstCard)) {
        if (l.head === '>') {
          const [mode = '', ...parts] = fields(l.rest)
          drafts.push({ mode: mode as Mode, parts, line: l.n, own: [] })
        } else drafts.at(-1)?.own.push(l)
      }
      for (const draft of drafts) {
        // `> flip` alone asks what the word means.
        if (draft.mode === 'flip' && draft.parts.length === 0 && gloss) draft.parts = [lemma, gloss]
        try {
          cards.push(card(draft, { lemma, kind, examples }, fi, analyzer))
        } catch (error) {
          errors.push(`line ${draft.line}, ${slug}: ${error instanceof ComposeError ? error.message : String(error)}`)
        }
      }
      if (drafts.length === 0) throw new ComposeError('the note has no cards')
      if (cards.length === 0) continue
      const doubt = orNull(get('doubt'))
      const spoken = get('spoken')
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
        },
        cards,
        ...SOURCE,
        reviewStatus: doubt === null && read ? 'reviewed' : 'needs-review',
        doubt: doubt ?? (read ? null : UNREAD),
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

function chapterBody(all: Line[]) {
  const sections: { heading: string; text: string; examples: Example[]; table: ReferenceTable | null }[] = []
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
    else if (l.head === '' && section) section.text = `${section.text} ${l.rest}`.trim()
    else if (l.head === 'ex' && section) section.examples.push(example(l.rest))
    else if (l.head === 'table' && section) section.table = { caption: l.rest, columns: [], rows: [] }
    else if (l.head === '|' && section?.table) {
      const cells = fields(l.rest.replace(/\s*\|$/u, ''))
      if (section.table.columns.length === 0) {
        section.table.columns = cells.map((c) => (c.endsWith(' (en)') ? { title: c.slice(0, -5), lang: 'en' } : { title: c, lang: 'fi' }))
      } else section.table.rows.push(cells)
    } else if (!['key', 'read', 'doubt', 'prefix'].includes(l.head)) throw new ComposeError(`line ${l.n}: "${l.head || l.rest.slice(0, 40)}" is not expected here`)
  }
  return { idea, sections, confusedWith }
}

/* ---------------------------------------------------------------- files */

const CEFR = ['A1.1', 'A1.2', 'A1.3', 'A2.1', 'A2.2', 'B1.1', 'B1.2', 'B2.1', 'B2.2', 'C1', 'C2']

export function composeChapter(source: string, manifest: Manifest, analyzer: FinnishAnalyzer): { chapter: unknown; errors: string[] } {
  const all = lines(source)
  const errors: string[] = []
  const head = (name: string) => all.find((l) => l.head === name)?.rest
  const key = head('key') ?? ''
  const entry = manifest.chapters.find((c) => c.key === key)
  if (!entry) return { chapter: null, errors: [`"${key}" is not a chapter in the manifest`] }
  const read = head('read') === 'yes'
  const headDoubt = orNull(all.slice(0, all.findIndex((l) => l.head === '==')).find((l) => l.head === 'doubt')?.rest)
  let body
  try {
    body = chapterBody(all)
  } catch (error) {
    return { chapter: null, errors: [error instanceof Error ? error.message : String(error)] }
  }
  const chapter = {
    key, domain: entry.domain, title: entry.title, cefr: entry.cefr, body, notes: notes(all, key, read, analyzer, errors), ...SOURCE,
    reviewStatus: read && headDoubt === null ? 'reviewed' : 'needs-review',
    doubt: headDoubt ?? (read ? null : UNREAD),
  }
  if (errors.length === 0) {
    const parsed = Chapter.safeParse(chapter)
    if (!parsed.success) for (const issue of parsed.error.issues) errors.push(`${issue.path.join('.')}: ${issue.message}`)
  }
  return { chapter, errors }
}

/** A pack is one folder of files, so that several can be written at the same time. Notes are ordered by level. */
export function composePack(sources: { name: string; text: string }[], manifest: Manifest, analyzer: FinnishAnalyzer): { pack: unknown; errors: string[] } {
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
    all.push(...notes(parsed, head('prefix') ?? key, head('read') === 'yes', analyzer, own))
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
    const { chapter, errors } = composeChapter(readFileSync(join(from, 'chapters', name), 'utf8'), manifest, analyzer)
    finish(path, chapter, errors)
  }
  for (const folder of readdirSync(join(from, 'packs')).sort()) {
    const parts = readdirSync(join(from, 'packs', folder)).filter((f) => f.endsWith('.txt')).sort()
    if (parts.length === 0 || !wanted(`packs/${folder}`)) continue
    const { pack, errors } = composePack(parts.map((p) => ({ name: p, text: readFileSync(join(from, 'packs', folder, p), 'utf8') })), manifest, analyzer)
    finish(`packs/${folder}`, pack, errors)
  }
  process.exitCode = failed > 0 ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2), await loadAnalyzer())
