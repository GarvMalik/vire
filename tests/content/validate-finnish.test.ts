import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkPicture, describe as line, headword, readPictures, validateContent, variants, words } from '../../scripts/validate-finnish'
import { loadAnalyzer, type FinnishAnalyzer } from '../../src/lib/nlp/finnish-analyzer'
import type { Chapter, ContentNote, Manifest, Pack } from '../../src/lib/shared/content'
import type { BuildExercise, GapExercise } from '../../src/lib/shared/practice'

let analyzer: FinnishAnalyzer
const made: string[] = []
const TOKENS = readFileSync('src/styles/tokens.css', 'utf8')
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const supplied = { source: 'test', licence: 'test', reviewStatus: 'reviewed' as const, doubt: null }
const example = { standard: 'Kirja on pöydällä.', spoken: 'Kirja on pöydäl.', regional: 'Kirja on pöyrällä.', gloss: null }

const note = (key: string): ContentNote => ({
  key,
  kind: 'word',
  lemma: 'pöytä',
  pos: 'noun',
  cefr: 'A1.1',
  gloss: 'table',
  detail: { nuance: 'The adessive *-lla* takes *t→d*.', spoken: 'pöytä', forms: [{ label: 'genitive', form: 'pöydän' }], examples: [example], strength: null, register: null, collocations: [], near: [] },
  cards: [
    {
      mode: 'typed',
      prompt: { lang: 'fi', instruction: 'Type the missing form', text: 'Kirja on ___.', cue: 'pöytä', gloss: 'The book is on the table.' },
      answer: {
        lang: 'fi', display: 'pöydällä', accept: ['pöydällä'], reject: [{ text: 'pöytällä', reason: 'The syllable is closed.' }],
        lemma: 'pöytä', features: { SIJAMUOTO: 'ulkoolento', NUMBER: 'singular' }, form: '*pöytä*, adessive', note: null, examples: [example],
      },
    },
  ],
  ...supplied,
})

type Fixture = { manifest: Manifest; chapter: Chapter; pack: Pack; extra: Record<string, unknown> }
const fixture = (): Fixture => ({
  manifest: {
    chapters: [{ key: 'fi.nouns.test', domain: 'nouns', title: 'Test', cefr: 'A1.1' }],
    packs: [{ key: 'fi.pack.test', track: 'fi', title: 'Test pack', items: 1 }],
  },
  chapter: {
    key: 'fi.nouns.test', domain: 'nouns', title: 'Test', cefr: 'A1.1',
    body: { idea: 'An idea about *pöytä*.', sections: [{ heading: 'One', text: 'Text.', examples: [example], table: { caption: 'T', columns: [{ title: 'Form', lang: 'fi' }, { title: 'Case', lang: 'en' }], rows: [['pöydä|llä', 'adessive']] } }], confusedWith: [] },
    notes: [1, 2, 3, 4, 5, 6].map((n) => note(`fi.nouns.test.n${n}`)),
    ...supplied,
  },
  pack: { key: 'fi.pack.test', track: 'fi', title: 'Test pack', intro: 'Intro.', notes: [note('fi.test.one')] },
  // Every note here is a table.
  extra: { 'repeated-words.json': [{ word: 'pöytä', items: 9 }] },
})

function run(change: (f: Fixture) => void = () => {}, complete = false, pictures?: Map<string, string>, pictureWords?: Map<string, string>) {
  const f = fixture()
  change(f)
  const dir = mkdtempSync(join(tmpdir(), 'vire-content-'))
  made.push(dir)
  mkdirSync(join(dir, 'chapters/nouns'), { recursive: true })
  mkdirSync(join(dir, 'packs'))
  const files = { 'manifest.json': f.manifest, 'confusion.json': [], 'chapters/nouns/test.json': f.chapter, 'packs/test.json': f.pack, ...f.extra }
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(value))
  const report = validateContent(dir, analyzer, { complete, ...(pictures ? { pictures } : {}), ...(pictureWords ? { pictureWords } : {}) })
  return { ...report, text: report.problems.map(line).join('\n') }
}
const plain: ContentNote['detail'] = { nuance: null, spoken: null, forms: [], examples: [], strength: null, register: null, collocations: [], near: [] }
/** Puts these notes into an English pack beside the Finnish one. */
function english(f: Fixture, ...items: Partial<ContentNote>[]) {
  f.manifest.packs.push({ key: 'en.pack.test', track: 'en', title: 'English', items: items.length })
  const card: ContentNote['cards'][number] = { mode: 'flip', prompt: { lang: 'en', instruction: 'What?', text: 'x', cue: null, gloss: null }, answer: { lang: 'en', display: 'y', accept: ['y'], reject: [], lemma: null, features: null, form: null, note: null, examples: [] } }
  const notes = items.map((item, i): ContentNote => ({ key: `en.test.n${i}`, kind: 'word', lemma: `word${i}`, pos: 'noun', cefr: 'C1', gloss: 'g', detail: plain, cards: [card], ...supplied, ...item }))
  f.extra['packs/english.json'] = { key: 'en.pack.test', track: 'en', title: 'English', intro: 'Intro.', notes } satisfies Pack
}
const first = (f: Fixture) => f.chapter.notes[0] as ContentNote
const card = (f: Fixture) => first(f).cards[0] as ContentNote['cards'][number]

describe('the content check', () => {
  it('REQ-026 passes good content', () => {
    expect(run().text).toBe('')
  })

  it('REQ-010 names the file, the place and the word it does not know', () => {
    const { text } = run((f) => {
      first(f).detail.examples = [{ ...example, standard: 'Kirja on pöytällä.', spoken: null, regional: null }]
    })
    expect(text).toContain('chapters/nouns/test.json notes.0 (fi.nouns.test.n1).detail.examples.0.standard: “pöytällä”')
  })

  it.each<[string, (f: Fixture) => void, string]>([
    ['marks in an example', (f) => void (first(f).detail.examples = [{ ...example, standard: 'Kirja on *pöydällä*.' }]), 'shown as it is'],
    ['marks in an answer', (f) => void (card(f).answer.display = '*pöydällä*'), 'shown as it is'],
    ['a table cell', (f) => void (f.chapter.body.sections[0]!.table!.rows = [['pöytä|llä', 'x']]), '“pöytällä”'],
    ['a marked form', (f) => void (f.chapter.body.idea = 'See *pöytällä*.'), '“pöytällä”'],
    ['a principal part', (f) => void (first(f).detail.forms = [{ label: 'genitive', form: 'pöytän' }]), '“pöytän”'],
    ['wrong features', (f) => void (card(f).answer.features = { SIJAMUOTO: 'sisaolento' }), 'does not read this as pöytä'],
    ['no lemma', (f) => void (card(f).answer.lemma = null), 'needs the lemma and features'],
    ['a gap not in the examples', (f) => void (card(f).prompt.text = 'Lasi on ___.'), 'not among the card’s examples'],
    ['a reject that is accepted', (f) => void card(f).answer.reject.push({ text: 'Pöydällä', reason: 'x' }), 'rejected and also accepted'],
    ['an answer in the gloss', (f) => void (card(f).prompt.gloss = 'It is pöydällä.'), 'the answer is visible'],
    ['an unexplained spoken form', (f) => void (first(f).detail.examples = [{ ...example, spoken: 'Kirja on tuolilla.' }]), '“tuolilla”: no spoken rule'],
    ['an unexplained regional form', (f) => void (first(f).detail.examples = [{ ...example, regional: 'Kirja on lauralla.' }]), 'no regional rule'],
    ['no spoken form', (f) => void (first(f).detail.spoken = null), 'needs its spoken form'],
    ['a doubt that stands', (f) => void (first(f).doubt = 'Is this said?'), 'reviewed, although a doubt stands'],
    ['no licence', (f) => void (first(f).licence = ''), 'licence'],
    ['too few notes', (f) => void f.chapter.notes.splice(0, 1), 'notes'],
    ['a duplicate key', (f) => void (f.pack.notes = [note('fi.nouns.test.n1')]), 'duplicate key'],
    ['R7.1.4 an English headword twice, written another way', (f) => english(f, { lemma: 'cop-out' }, { lemma: 'to cop out', pos: 'verb' }), 'the same English headword is already in the packs as en.test.n0'],
    ['R7.1.4 a judgement of currency without its month', (f) => english(f, { detail: { ...plain, currency: 'current' } }), '"currency:" and "checked:" go together'],
    ['R7.1.4 slang that does not say how rude it is', (f) => english(f, { detail: { ...plain, register: 'slang; British' } }), 'slang needs "region:" and "rudeness:"'],
    ['the same word twice in the packs', (f) => void (f.pack.notes = [note('fi.pack.a'), note('fi.pack.b')]), 'already in the packs'],
    ['R7.2.1 a word that a chapter teaches already, with the same meaning', (f) => void (f.extra['repeated-words.json'] = []), 'already in the course as fi.nouns.test.n1'],
    ['R7.2.1 one item more than a repeated word may have', (f) => void (f.extra['repeated-words.json'] = [{ word: 'pöytä', items: 2 }]), 'already in the course as fi.nouns.test.n1, fi.nouns.test.n2'],
    ['a title unlike the manifest', (f) => void (f.chapter.title = 'Other'), 'differs from the manifest'],
    ['an unknown chapter', (f) => void f.chapter.body.confusedWith.push({ key: 'fi.nouns.none', why: 'x' }), 'unknown chapter key'],
  ])('REQ-022 fails on %s', (_name, change, message) => {
    expect(run(change).text).toContain(message)
  })

  it('REQ-034 checks every turn and every good answer of a conversation', () => {
    const say = (standard: string, gloss: string | null = 'x') => ({ standard, spoken: null, regional: null, gloss })
    const talk = (change: (n: ContentNote) => void = () => {}) =>
      run((f) => {
        const n = note('fi.test.one')
        n.kind = 'concept'
        n.lemma = 'kirja'
        n.detail = { ...plain, dialogue: [{ ...say('Missä kirja on?'), who: 'they' }, { ...say('Kirja on pöydällä.'), who: 'you' }, { ...say('Kiitos!'), who: 'they' }] }
        n.cards = [{
          mode: 'upgrade',
          prompt: { lang: 'en', instruction: 'Answer in the conversation', text: 'It is on the table.', cue: null, gloss: null, turns: n.detail.dialogue!.slice(0, 1) },
          answer: { lang: 'fi', display: 'Kirja on pöydällä.', accept: ['Kirja on pöydällä.', 'Se on pöydällä.'], reject: [], lemma: null, features: null, form: null, note: null, examples: [say('Kirja on pöydällä.'), say('Se on pöydällä.')], turns: n.detail.dialogue!.slice(2) },
        }]
        change(n)
        f.pack.notes = [n]
      }).text
    expect(talk()).toBe('')
    expect(talk((n) => void (n.detail.dialogue![2]!.standard = 'Kiitoz!'))).toContain('Kiitoz')
    expect(talk((n) => void (n.detail.dialogue![0]!.gloss = null))).toContain('a turn needs its English')
    expect(talk((n) => void (n.cards[0]!.answer.accept = ['Kirja on pöydällä.']))).toContain('2 to 4 different good answers')
    expect(talk((n) => void (n.cards[0]!.prompt.turns = []))).toContain('the turns are not those of the item')
    expect(talk((n) => void (n.cards[0]!.mode = 'flip'))).toContain('only an upgrade card can hold a conversation')
  })

  it('REQ-010 a reworded spoken line is checked word by word, not against the standard line', () => {
    const line = (reworded: boolean, spoken = 'Se on varmaan kotona.') =>
      run((f) => void (first(f).detail.examples = [{ standard: 'Hän lienee talossa.', spoken, regional: null, gloss: null, ...(reworded ? { reworded } : {}) }])).text
    expect(line(false)).toContain('varmaan')
    expect(line(true)).not.toContain('varmaan')
    expect(line(true, 'Se on blorf.')).toContain('blorf')
  })

  it('REQ-010 takes a reviewed exception and a listed spoken form', () => {
    const report = run((f) => {
      first(f).detail.examples = [{ standard: 'Minä näen blorbin.', spoken: 'Mä näen blorbin.', regional: null, gloss: null }]
      f.extra['exceptions.json'] = [{ word: 'blorbin', reason: 'test', source: 'test' }, { word: 'unneeded', reason: 'test', source: 'test' }]
      f.extra['spoken-forms.json'] = [{ form: 'mä', standard: 'minä', reason: 'pronoun' }]
    })
    expect(report.text).toBe('')
    expect(report.unused).toEqual(['unneeded'])
  })

  it('REQ-010 lets speech leave out the lemma, and show a shorter accepted form in the gap', () => {
    const report = run((f) => {
      const answer = card(f).answer
      Object.assign(answer, { register: 'spoken', accept: ['pöydällä', 'pöydäl'], lemma: null, features: null, examples: [{ ...example, regional: null }] })
      f.extra['spoken-forms.json'] = [{ form: 'pöydäl', standard: 'pöydällä', reason: 'final vowel' }]
    })
    expect(report.text).toBe('')
  })

  it('REQ-026 lists what is missing, and fails on it only when asked to be complete', () => {
    const more = (f: Fixture) => {
      f.manifest.chapters.push({ key: 'fi.nouns.later', domain: 'nouns', title: 'Later', cefr: 'A2.1' })
      f.manifest.packs[0]!.items = 5
    }
    const listed = run(more)
    expect(listed.problems).toEqual([])
    expect(listed.pending).toEqual(['chapter not written: fi.nouns.later', 'pack fi.pack.test: 1 of 5 items'])
    expect(run(more, true).problems).toHaveLength(2)
  })

  it('REQ-029 passes on the supplied pictures, which all have a description', () => {
    const { names, problems } = readPictures('src/pictures', TOKENS)
    expect(problems.map(line)).toEqual([])
    expect(names.size).toBeGreaterThan(200)
  })

  it('REQ-029 an item cannot name a missing picture, and a rule has none', () => {
    const named = (f: Fixture) => void (first(f).detail.picture = 'poyta')
    expect(run(named, false, new Map([['poyta', 'a table']])).problems).toEqual([])
    expect(run(named, false, new Map([['talo', 'a house']])).text).toContain('there is no picture called poyta')
    expect(run((f) => { named(f); first(f).kind = 'concept' }, false, new Map([['poyta', 'a table']])).text).toContain('not for a rule')
  })

  it('REQ-029 a picture that is the question does not say the Finnish word, and is one of the supplied ones', () => {
    const asks = (alt: string) => (f: Fixture) => {
      const { cards } = first(f)
      Object.assign(cards[0]!.prompt, { text: 'Kirja on ___.', gloss: null, picture: { name: 'poyta', alt } })
    }
    const pictures = (alt: string) => new Map([['poyta', alt]])
    expect(run(asks('a table'), false, pictures('a table')).problems).toEqual([])
    expect(run(asks('a book on it: pöydällä'), false, pictures('a book on it: pöydällä')).text).toContain('the answer is visible')
    expect(run(asks('a chair'), false, pictures('a table')).text).toContain('there is no picture poyta that shows “a chair”')
    expect(run(asks('a table'), false, pictures('a table'), new Map([['poyta', 'tuoli']])).text).toContain('the picture shows tuoli, not this word')
  })

  it('REQ-010 a genitive may have a possessive ending, which the analyser reads as the basic form', () => {
    const accepts = (form: string) => run((f) => void Object.assign(first(f).cards[0]!.answer, { display: 'pöydän', accept: ['pöydän', form], features: { SIJAMUOTO: 'omanto', NUMBER: 'singular' } })).text
    expect(accepts('pöytäni')).not.toContain('does not read this as')
    expect(accepts('pöytä')).toContain('does not read this as')
    expect(accepts('pöydälläni')).toContain('does not read this as')
  })

  it('REQ-010 a cue can give the first letters of the answer, and any other cue is a word', () => {
    const cue = (text: string) => run((f) => void (first(f).cards[0]!.prompt.cue = text)).text
    expect(cue('pöyd…')).not.toContain('prompt.cue')
    expect(cue('pöyd')).toContain('prompt.cue')
  })

  it('REQ-012 R7.2.2 a card that asks for a spoken form may stand in a spoken sentence', () => {
    const spoken = (register?: 'spoken') => (f: Fixture) => {
      const { answer, prompt } = first(f).cards[0]!
      prompt.text = 'Mä oon ___.'
      Object.assign(answer, { display: 'pöydäl', accept: ['pöydäl'], lemma: null, features: null, reject: [], examples: [{ standard: 'Minä olen pöydällä.', spoken: 'Mä oon pöydäl.', regional: null, gloss: null }], ...(register ? { register } : {}) })
    }
    expect(run(spoken('spoken')).text).not.toContain('cards.0.prompt.text')
    expect(run(spoken()).text).toContain('cards.0.prompt.text')
  })

  it('R7.4.2 validates prompt.audio on listen cards and blocks pre-reveal leaks', () => {
    const makeListen = (over: Partial<ContentNote['cards'][number]['prompt']> = {}, mode: ContentNote['cards'][number]['mode'] = 'listen') => (f: Fixture) => {
      f.chapter.notes[0]!.cards[0] = {
        mode,
        prompt: {
          lang: 'en',
          instruction: 'Listen, and choose what you hear',
          text: 'Which standard sentence matches what you hear?',
          cue: null,
          gloss: null,
          audio: 'Kirja on pöydäl.',
          options: ['Kirja on pöydällä.', 'Kirja oli pöydällä.', 'Kirja on pöydältä.'],
          ...over,
        },
        answer: {
          lang: 'fi',
          display: 'Kirja on pöydällä.',
          register: 'spoken',
          accept: ['Kirja on pöydällä.'],
          reject: [],
          lemma: null,
          features: null,
          form: null,
          note: null,
          examples: [example],
        },
      }
    }
    expect(run(makeListen()).text).toBe('')
    expect(run(makeListen({ audio: 'Kirja on blorf.' })).text).toContain('“blorf”')
    expect(run(makeListen({ text: 'You hear Kirja on pöydäl. here.' })).text).toContain('the spoken clip is visible')
    expect(run(makeListen({ audio: 'Kirja on *pöydäl*.' })).text).toContain('shown as it is')
    expect(run(makeListen({}, 'decide')).text).toContain('only a listening card')
  })

  it.each([
    ['<script>alert(1)</script>', 'not a'],
    ['<path d="M0 0" onload="x()" />', 'onload is not allowed'],
    ['<path d="M0 0" fill="#ff0000" />', 'not a picture colour'],
    ['<path d="M0 0" fill="var(--pic-none)" />', 'not a picture colour'],
    ['<path d="M0 0" fill="url(https://example.com/x)" />', 'points outside'],
    ['<image href="https://example.com/x.png" />', '<image> is not allowed'],
    ['<foreignObject><p>x</p></foreignObject>', 'is not allowed'],
    ['<path d="M0 0" onload=x() />', 'not a shape'],
    ['text', 'not a shape'],
  ])('REQ-029 refuses a picture that holds %s', (inside, message) => {
    const known = new Set(['--pic-clay'])
    const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">${body}</svg>`
    expect(checkPicture(svg('<path d="M0 0" fill="var(--pic-clay)" />'), known)).toEqual([])
    expect(checkPicture(svg(inside), known).join('\n')).toContain(message === 'not a' ? '<script> is not allowed' : message)
  })

  it('REQ-026 passes on the supplied content', () => {
    expect(validateContent('src/content', analyzer, { pictures: readPictures('src/pictures', TOKENS).names }).problems.map(line)).toEqual([])
  })

  it('REQ-010 leaves endings, changes and sounds out of the word check', () => {
    expect(words('-lla, t→d, kk : k, nuku- and pöydällä')).toEqual(['and', 'pöydällä'])
  })

  it('REQ-010 derives common spoken forms by rule, and regional ones only when asked', () => {
    expect(variants('punainen').has('punanen')).toBe(true)
    expect(variants('vikailmoituksen').has('vikailmotuksen')).toBe(true)
    expect(variants('talossa').has('talos')).toBe(true)
    expect(variants('pöydällä').has('pöyrällä')).toBe(false)
    expect(variants('pöydällä', true).has('pöyrällä')).toBe(true)
  })
})

describe('REQ-035 the exercises of a chapter', () => {
  const gap = (): GapExercise => ({
    kind: 'try', slug: 'on-the-bridge',
    prompt: { lang: 'fi', instruction: 'Type the missing form', text: 'Seison ___.', cue: 'silta', gloss: 'I’m on the bridge.' },
    answer: { lang: 'fi', display: 'sillalla', accept: ['sillalla'], reject: [], lemma: 'silta', features: { SIJAMUOTO: 'ulkoolento', NUMBER: 'singular' }, form: null, note: { text: 'Weak.', contrast: null }, examples: [{ standard: 'Seison sillalla.', spoken: null, regional: null, gloss: null }] },
  })
  const build = (): BuildExercise => ({
    kind: 'build', slug: 'found-the-key', gloss: 'I found the key today.', end: '.', orders: [[0, 1, 2]], rule: { text: 'Total.', contrast: null },
    pieces: [{ text: 'löysin' }, { text: 'avaimen', form: { base: 'avain', accept: ['avaimen'], reject: [], lemma: 'avain', features: { SIJAMUOTO: 'omanto', NUMBER: 'singular' } } }, { text: 'tänään' }],
  })
  const check = (change: (g: GapExercise, b: BuildExercise, f: Fixture) => void = () => {}) =>
    run((f) => {
      const [g, b] = [gap(), build()]
      f.chapter.body.sections[0]!.exercises = [g, b]
      change(g, b, f)
    }).text

  it('REQ-035 passes good exercises', () => expect(check()).toBe(''))

  it.each<[string, (g: GapExercise, b: BuildExercise, f: Fixture) => void, string]>([
    ['an answer that the section says', (_g, _b, f) => void (f.chapter.body.sections[0]!.text = 'As in *sillalla*.'), 'the section just above says the answer'],
    ['an answer in the prompt', (g) => void (g.prompt.gloss = 'sillalla'), 'the answer is visible'],
    ['an unknown form', (_g, b) => void (b.pieces[2]!.text = 'tänäänn'), '“tänäänn”'],
    ['a form that is not of its base word', (_g, b) => void (b.pieces[1]!.form!.lemma = 'katu'), 'does not read this as katu'],
    ['a base word that is its own answer', (_g, b) => void (b.pieces[1]!.form!.accept = ['avaimen', 'avain']), 'visible in a piece'],
    ['a name that an item has', (g) => void (g.slug = 'n1'), 'already has an item or exercise with this name'],
    ['a sentence that the chapter says', (g, b) => void (b.pieces = [{ text: 'seison' }, { text: 'sillalla' }, { text: 'nyt' }], (g.prompt.text = 'Seison ___ nyt.')), 'already says this sentence'],
    ['an item that is not there', (_g, _b, f) => void (f.chapter.body.sections[0]!.items = ['fi.nouns.test.n9']), 'has no such item'],
    ['an item under two sections', (_g, _b, f) => void (f.chapter.body.sections = ['A', 'B'].map((heading) => ({ heading, text: 'T.', examples: [], table: null, items: ['fi.nouns.test.n1'] }))), 'already explained by section 1'],
    ['an order that uses a piece twice', (_g, b) => void (b.orders = [[0, 1, 1]]), 'does not use every piece once'],
  ])('REQ-035 finds %s', (_name, change, message) => {
    expect(check(change)).toContain(message)
  })
})

describe('R7.1.4 English items', () => {
  it('R7.1.4 compares headwords without articles, case, accents and punctuation', () => {
    for (const same of ['a cop-out', 'Cop out', 'to cop out', 'the COP‑OUT!']) expect(headword(same)).toBe('cop out')
    expect(headword('can’t be arsed')).toBe(headword("can't be arsed"))
    expect(headword('déjà vu')).toBe('deja vu')
    // An article alone, or inside, is part of the word.
    expect([headword('the'), headword('take a rain check'), headword('another')]).toEqual(['the', 'take a rain check', 'another'])
  })

  it('R7.1.4 different headwords with every new field pass', () => {
    const detail = { ...plain, register: 'slang', region: 'british', rudeness: 'none', currency: 'current', checkedAt: '2026-12', tier: 1, emotionalTone: 'warm', registerBoundary: 'not in a letter', neutralEquivalent: 'tired', literalMeaning: 'x', origin: 'London' } as const
    expect(run((f) => english(f, { lemma: 'bail', detail }, { lemma: 'bail out' })).text).toBe('')
  })

  it('R7.1.4 the course has the fields for all its slang and idioms', () => {
    for (const pack of ['slang-british', 'slang-american', 'slang-genz', 'idioms', 'rare-finds', 'slang-british-daily', 'slang-american-daily', 'slang-genz-social', 'idioms-everyday']) {
      for (const n of (JSON.parse(readFileSync(`src/content/packs/${pack}.json`, 'utf8')) as Pack).notes)
        expect([n.detail.region, n.detail.rudeness, n.detail.currency, n.detail.checkedAt, n.detail.tier, n.detail.neutralEquivalent], n.key).not.toContain(undefined)
    }
  })

  it('R7.5.2 R7.5.3 Phase 7.5 Batch 1 sub-packs meet C1-C2 depth, recognition-first ordering, and needs-review provenance', () => {
    for (const pack of ['slang-british-daily', 'slang-american-daily', 'slang-genz-social', 'idioms-everyday']) {
      const data = JSON.parse(readFileSync(`src/content/packs/${pack}.json`, 'utf8')) as Pack
      expect(data.notes.length, pack).toBeGreaterThanOrEqual(25)
      expect(data.notes.length, pack).toBeLessThanOrEqual(35)
      for (const n of data.notes) {
        expect(n.reviewStatus, n.key).toBe('needs-review')
        expect(n.detail.readBy, n.key).toBeUndefined()
        expect([n.detail.region, n.detail.rudeness, n.detail.currency, n.detail.checkedAt, n.detail.tier, n.detail.emotionalTone, n.detail.registerBoundary, n.detail.neutralEquivalent], n.key).not.toContain(undefined)
        expect(n.detail.examples.length, n.key).toBeGreaterThanOrEqual(2)
        expect(n.detail.near.length, n.key).toBeGreaterThanOrEqual(2)
        expect(n.cards.length, n.key).toBeGreaterThanOrEqual(2)
        expect(n.cards.length, n.key).toBeLessThanOrEqual(3)
        // Contextual recognition first for Gen Z, rude, and regional items.
        if (pack === 'slang-genz-social' || n.detail.rudeness === 'rude' || n.detail.region === 'british' || n.detail.region === 'american') {
          expect(n.cards[0]?.mode, n.key).toBe('flip')
        }
      }
    }
  })
})

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]!
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cur = dp[j]!
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j]!, dp[j - 1]!)
      prev = cur
    }
  }
  return dp[b.length]!
}

describe('R7.4.1 listening distractors', () => {
  it('R7.4.1 keeps every word-level listening distractor in Finnish packs within 3 edits of the answer', () => {
    for (const pack of ['housing', 'health', 'transport', 'work', 'spoken', 'core']) {
      const data = JSON.parse(readFileSync(`src/content/packs/${pack}.json`, 'utf8')) as Pack
      for (const n of data.notes) {
        for (const c of n.cards) {
          if (c.mode !== 'listen' || !c.prompt.options || c.prompt.audio) continue
          const target = c.answer.display.toLowerCase()
          const distractors = c.prompt.options.filter((o) => o.toLowerCase() !== target)
          expect(distractors.length, n.key).toBeGreaterThanOrEqual(1)
          for (const option of distractors) {
            expect(editDistance(target, option.toLowerCase()), `${n.key}: ${target} vs ${option}`).toBeLessThanOrEqual(3)
          }
        }
      }
    }
  })

  it('R7.4.1 the dictionary form is not a safe guess on the cards that ask which form is heard', () => {
    const asked = new Map<string, boolean[]>()
    for (const pack of ['housing', 'health', 'transport', 'work', 'spoken']) {
      for (const n of (JSON.parse(readFileSync(`src/content/packs/${pack}.json`, 'utf8')) as Pack).notes)
        for (const c of n.cards) if (c.mode === 'listen' && c.prompt.text === 'Which form do you hear?') asked.set(pack, [...(asked.get(pack) ?? []), c.answer.display === n.lemma])
    }
    expect([...asked.values()].flat().length).toBeGreaterThanOrEqual(80)
    for (const [pack, dictionary] of asked) if (dictionary.length >= 10) expect(dictionary.filter(Boolean).length / dictionary.length, pack).toBeLessThanOrEqual(0.4)
  })

  it('R7.4.2 no listening card offers two sentences that sound the same', () => {
    // A command lengthens the next consonant, so `tule tänne` sounds like `tulet tänne`.
    const heard = (s: string) => s.toLowerCase().replace(/[.,!?]/gu, '').replace(/t (?=t)/gu, ' ')
    const files = readdirSync('src/content', { recursive: true, encoding: 'utf8' }).filter((f) => /^(?:chapters|packs)\/.+\.json$/u.test(f))
    expect(files.length).toBeGreaterThan(90)
    for (const file of files) {
      for (const n of (JSON.parse(readFileSync(`src/content/${file}`, 'utf8')) as Pack).notes)
        for (const c of n.cards) if (c.mode === 'listen' && c.prompt.options) expect(new Set(c.prompt.options.map(heard)).size, n.key).toBe(c.prompt.options.length)
    }
  })

  it('R7.5.3 the length of an answer does not give it away on the English choice cards', () => {
    for (const pack of ['slang-british-daily', 'slang-american-daily', 'slang-genz-social', 'idioms-everyday']) {
      const cards = (JSON.parse(readFileSync(`src/content/packs/${pack}.json`, 'utf8')) as Pack).notes.flatMap((n) => n.cards).filter((c) => c.mode === 'decide' && c.prompt.options)
      const others = (c: (typeof cards)[number]) => (c.prompt.options ?? []).filter((o) => o !== c.answer.display).map((o) => o.length)
      const longest = cards.filter((c) => c.answer.display.length > Math.max(...others(c))).length
      const shortest = cards.filter((c) => c.answer.display.length < Math.min(...others(c))).length
      expect(longest / cards.length, `${pack}, longest`).toBeLessThanOrEqual(0.4)
      expect(shortest / cards.length, `${pack}, shortest`).toBeLessThanOrEqual(0.4)
    }
  })

  it('R7.4.2 provides at least 2 sentence-level listening cards in every spoken chapter plus boundary and length, defaulting new notes to needs-review', () => {
    const targets = [
      'chapters/sounds/boundary.json',
      'chapters/sounds/length.json',
      'chapters/spoken/consonants.json',
      'chapters/spoken/endings.json',
      'chapters/spoken/numbers.json',
      'chapters/spoken/particles.json',
      'chapters/spoken/pronouns.json',
      'chapters/spoken/questions.json',
      'chapters/spoken/short-verbs.json',
      'chapters/spoken/tampere.json',
      'chapters/spoken/vowels.json',
      'chapters/spoken/words.json',
    ]
    for (const file of targets) {
      const ch = JSON.parse(readFileSync(`src/content/${file}`, 'utf8')) as Chapter
      const sentenceListen = ch.notes.flatMap((n) =>
        n.cards
          .filter((c) => c.mode === 'listen' && words(c.prompt.audio ?? c.answer.display).length >= 2)
          .map((c) => ({ note: n, card: c })),
      )
      expect(sentenceListen.length, file).toBeGreaterThanOrEqual(2)
      for (const { note: n } of sentenceListen) {
        if (n.key.includes('.kuuntele-')) {
          expect(n.reviewStatus, n.key).toBe('needs-review')
          expect(n.detail.readBy, n.key).toBeUndefined()
        }
      }
    }
  })

  it('R8.1.2 populates region, rudeness, currency, checkedAt, and tier across 100% of English packs while preserving needs-review counts', () => {
    const manifest = JSON.parse(readFileSync('src/content/manifest.json', 'utf8')) as { packs: { key: string; track: string }[] }
    const enFiles = [
      'english.json',
      'c1-swaps.json',
      'idioms.json',
      'rare-finds.json',
      'slang-british.json',
      'slang-american.json',
      'slang-genz.json',
      'slang-british-daily.json',
      'slang-american-daily.json',
      'slang-genz-social.json',
      'idioms-everyday.json',
    ]
    expect(manifest.packs.filter((p) => p.track === 'en')).toHaveLength(enFiles.length)
    let total = 0
    for (const file of enFiles) {
      const pack = JSON.parse(readFileSync(`src/content/packs/${file}`, 'utf8')) as { key: string; notes: ContentNote[] }
      for (const n of pack.notes) {
        total++
        expect(n.detail.region, n.key).toBeDefined()
        expect(n.detail.rudeness, n.key).toBeDefined()
        expect(n.detail.currency, n.key).toBeDefined()
        expect(n.detail.checkedAt, n.key).toMatch(/^20\d\d-(0[1-9]|1[0-2])$/)
        expect(n.detail.tier, n.key).toBeDefined()
      }
      if (pack.key === 'en.pack.precision') {
        expect(pack.notes.filter((n) => n.reviewStatus === 'needs-review')).toHaveLength(20)
      }
      if (pack.key === 'en.pack.c1-swaps') {
        expect(pack.notes.filter((n) => n.reviewStatus === 'needs-review')).toHaveLength(0)
      }
    }
    expect(total).toBe(322)
  })
})
