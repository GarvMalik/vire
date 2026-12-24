import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadAnalyzer, type FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { Chapter, Manifest, Pack } from '~/lib/shared/content'
import { composeChapter, composePack, type ReadersOf } from '../../scripts/compose-content'

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})
const manifest = Manifest.parse(JSON.parse(readFileSync('src/content/manifest.json', 'utf8')))
const by = (...readers: ('person' | 'ai' | 'early-ai')[]): ReadersOf => () => new Set(readers)
const compose = (text: string, readers = by('early-ai')) => {
  const { pack, errors } = composePack([{ name: 'a.txt', text: `key: fi.pack.core\nprefix: fi.core\nintro: Words.\n${text}`, readers }], manifest, analyzer)
  return { errors, notes: errors.length > 0 ? [] : Pack.parse(pack).notes }
}
const talo = '# talo | talo | word | noun | A1.1 | house\nex: Asun talossa. | Mä asun talossa. | I live in a house.\n'

describe('REQ-035 the exercises of a chapter', () => {
  const items = Array.from({ length: 6 }, (_, i) => `# n${i} | talo | concept | - | A1.1 | x\nex: Asun talossa. | - | I live in a house.\n> typed | Asun ___. | talossa | talo`).join('\n')
  const chapter = (section: string, readers?: ReadersOf, top = '') => {
    const made = composeChapter(`key: fi.object.decision\n${top}idea: An idea.\n== One\nText.\n${section}\n${items}`, manifest, analyzer, readers)
    return { errors: made.errors.join('\n'), section: made.errors.length > 0 ? null : Chapter.parse(made.chapter).body.sections[0] }
  }
  const gap = 'try: silta | Seison ___. | sillalla | silta | I’m on the bridge.\nno: siltalla = Weak.\nrule: Weak.'
  const build = 'build: avain | I found the key today. | löysin + avain > avaimen + tänään\nalso: tänään + löysin + avaimen\nnot: avaimen + tänään + löysin = Odd.\nno: avain > avainta = Found.\nrule: Total.'

  it('REQ-035 fills in the grammar of a gap and of a base word, and the places of the pieces', () => {
    expect(chapter(`${gap}\n${build}`).section?.exercises).toMatchObject([
      { kind: 'try', slug: 'silta', prompt: { text: 'Seison ___.', cue: 'silta' }, answer: { accept: ['sillalla'], lemma: 'silta', features: { SIJAMUOTO: 'ulkoolento' }, examples: [{ standard: 'Seison sillalla.' }] } },
      {
        kind: 'build', end: '.', orders: [[0, 1, 2], [2, 0, 1]], otherwise: [{ order: [1, 2, 0], reason: 'Odd.' }],
        pieces: [{ text: 'löysin' }, { text: 'avaimen', form: { base: 'avain', accept: ['avaimen'], reject: [{ text: 'avainta', reason: 'Found.' }], lemma: 'avain', features: { SIJAMUOTO: 'omanto' } } }, { text: 'tänään' }],
      },
    ])
  })

  it('REQ-035 a chapter without exercises has no such field, and only a person counts as a reader', () => {
    expect(Object.keys(chapter('').section ?? {})).toEqual(['heading', 'text', 'examples', 'table'])
    expect('readBy' in (chapter(gap, by('ai')).section?.exercises?.[0] ?? {})).toBe(false)
    expect(chapter(gap, by('person')).section?.exercises?.[0]?.readBy).toBe('person')
  })

  it.each([
    ['an item without a section', 'items: n0 n1', 'no "items:" line names fi.object.decision.n2'],
    ['a gap without a rule', 'try: a | Seison ___. | sillalla | silta | x', 'needs a "rule:"'],
    ['a gap without its meaning', 'try: a | Seison ___. | sillalla | silta\nrule: x', 'what it means'],
    ['a form of another word', 'build: a | x | löysin + katu > avaimen + tänään\nrule: x', 'does not read "avaimen" as katu'],
    ['an order with a piece missing', `${build}\nalso: löysin + avaimen`, 'not the same pieces'],
    ['an order written twice', `${build}\nalso: löysin + avaimen + tänään`, 'written twice'],
    ['a wrong form of no piece', `${build}\nno: katu > kadun = x`, 'no piece shows "katu"'],
    ['two pieces alike', 'build: a | x | tänään + löysin + tänään\nrule: x', 'two pieces are alike'],
  ])('REQ-035 refuses %s', (_name, section, message) => {
    expect(chapter(section).errors).toContain(message)
  })

  it('REQ-035 an item that no section explains is named at the top', () => {
    expect(chapter('items: n0 n1 n2 n3', undefined, 'unexplained: n4 n5\n').errors).toBe('')
  })
})

describe('REQ-026 the course as it is written', () => {
  it('REQ-026 fills in grammar, gloss and example from the sentence', () => {
    const [note] = compose(`${talo}> typed | Asun ___. | talossa | talo\nno: talolla = On the roof, or by the house.\n> flip`).notes
    expect(note?.cards[0]).toMatchObject({
      prompt: { instruction: 'Type the missing form', cue: 'talo', gloss: 'I live in a house.' },
      answer: { accept: ['talossa'], lemma: 'talo', features: { SIJAMUOTO: 'sisaolento', NUMBER: 'singular' }, form: '*talo*, inessive', examples: [{ spoken: 'Mä asun talossa.' }] },
    })
    expect(note?.cards[1]).toMatchObject({ prompt: { text: 'talo' }, answer: { lang: 'en', display: 'house' } })
  })

  it('REQ-029 an item names its picture, and an item without one has no such field', () => {
    expect(compose(`${talo}picture: talo\n> flip`).notes[0]?.detail.picture).toBe('talo')
    expect('picture' in (compose(`${talo}> flip`).notes[0]?.detail ?? {})).toBe(false)
    expect(compose(`${talo}picture: ../talo.svg\n> flip`).errors).toHaveLength(1)
  })

  it('REQ-029 a card can ask with a picture, and says in English what it shows', () => {
    const huivi = '# huivi | huivi | word | noun | A1.2 | scarf\nex: Laita huivi kaulaan. | - | Put on a scarf.\n'
    const [card] = compose(`${huivi}> typed | Kuvassa on ___. | huivi |\npicture: huivi`).notes[0]?.cards ?? []
    expect(card).toMatchObject({
      prompt: { instruction: 'Name what the picture shows', cue: 'h…', gloss: null, picture: { name: 'huivi', alt: 'a scarf' } },
      answer: { accept: ['huivi'], lemma: 'huivi', examples: [{ standard: 'Laita huivi kaulaan.' }] },
    })
    expect(compose(`${huivi}> typed | Kuvassa on ___. | huivi |\npicture: nothing`).errors[0]).toContain('no picture called nothing')
    expect(compose(`${huivi}> flip\npicture: huivi`).errors[0]).toContain('only a typed Finnish card')
  })

  it('R7.4.2 composes optional audio: on listen cards only and omits it elsewhere', () => {
    const [withAudio] = compose(
      `${talo}> listen | Which standard sentence matches what you hear? | Asun talossa.\nlang: en\naudio: Mä asun talossa.\noptions: Asun talossa.; Asuin talossa.; Asut talossa.`,
    ).notes[0]?.cards ?? []
    expect(withAudio?.prompt).toMatchObject({
      instruction: 'Listen, and choose what you hear',
      audio: 'Mä asun talossa.',
      options: ['Asun talossa.', 'Asuin talossa.', 'Asut talossa.'],
    })
    const [plainListen] = compose(`${talo}> listen | Which word is it? | talo\nlang: en\noptions: talo; palo; tulo`).notes[0]?.cards ?? []
    expect('audio' in (plainListen?.prompt ?? {})).toBe(false)
    expect(plainListen?.prompt.instruction).toBe('Listen, and choose the word you hear')
    expect(compose(`${talo}> flip\naudio: Mä asun talossa.`).errors[0]).toContain('only a listen card')
  })

  it('REQ-022 R7.2.4 only a person, or an early AI reading, makes an item reviewed, and no reader lifts a doubt', () => {
    const status = (readers: ReadersOf, body = `${talo}> flip`) => compose(body, readers).notes.map((n) => [n.reviewStatus, n.doubt, n.detail.readBy])[0]
    expect(status(by())).toEqual(['needs-review', null, undefined])
    expect(status(by('ai'))).toEqual(['needs-review', null, undefined])
    expect(status(by('early-ai'))).toEqual(['reviewed', null, undefined])
    expect(status(by('ai', 'person'))).toEqual(['reviewed', null, 'person'])
    expect(status(by('person'), `${talo}doubt: Is this said?\n> flip`)).toEqual(['needs-review', 'Is this said?', 'person'])
    expect(composePack([{ name: 'a.txt', text: `key: fi.pack.core\nintro: Words.\nread: yes\n${talo}> flip` }], manifest, analyzer).errors.join()).toContain('reading-log.txt')
  })

  it('REQ-026 a form after the negative verb is not called an imperative or a third person', () => {
    const made = (sentence: string, form: string, lemma: string) =>
      compose(`# x | ${lemma} | word | verb | A1.1 | x\nex: ${sentence.replace('___', form)} | - | x\n> typed | ${sentence} | ${form} | ${lemma}`).notes[0]?.cards[0]?.answer
    expect(made('En ___ sinne.', 'mene', 'mennä')).toMatchObject({ features: { NEGATIVE: 'both', TENSE: 'present_simple' }, form: '*mennä*, form after the negative verb, present' })
    expect(made('Älä ___ koiraa.', 'pelkää', 'pelätä')?.features).toEqual({ NEGATIVE: 'both', TENSE: 'present_simple' })
    expect(made('En ___ sitä.', 'uskoisi', 'uskoa')?.features).toEqual({ NEGATIVE: 'both', MOOD: 'conditional' })
    expect(made('En tiedä, ketä ___.', 'äänestän', 'äänestää')?.features).toMatchObject({ PERSON: '1' })
  })

  it('REQ-034 a conversation leaves one turn open, and shows nothing of it or of what follows', () => {
    const talk = '# hei | tervehdys | concept | - | A1.1 | Saying hello\nthey: Hei! Kuka sinä olet? | Hei! Kuka sä oot? | Hi! Who are you?\nyou: Olen Sam. | Mä oon Sam. | I’m Sam.\nthey: Hauska tavata. | - | Nice to meet you.\n'
    const [note] = compose(`${talo}> flip\n\n${talk}> talk | 2 | Say your name.\nsay: Minä olen Sam. | Mä oon se Sam. | I’m that Sam.`).notes.slice(1)
    expect(note?.detail.dialogue?.map((t) => t.who)).toEqual(['they', 'you', 'they'])
    const card = note?.cards[0]
    expect(card).toMatchObject({ mode: 'upgrade', prompt: { lang: 'en', text: 'Say your name.', turns: [{ who: 'they' }] }, answer: { accept: ['Mä oon Sam.', 'Mä oon se Sam.'], turns: [{ standard: 'Hauska tavata.' }] } })
    expect(JSON.stringify(card?.prompt)).not.toMatch(/oon Sam|Hauska/)
    const said = (body: string) => compose(body).errors.join()
    expect(said(`${talk}> talk | 1 | Say hello.\nsay: Moi. | - | Hi.`)).toContain('not one of the learner’s')
    expect(said(`${talk}> talk | 2 | Say your name.`)).toContain('1 to 3 other good answers')
    expect(said(`${talo}> talk | 1 | Say hello.\nsay: Moi. | - | Hi.`)).toContain('needs the lines')
    expect('dialogue' in (compose(`${talo}> flip`).notes[0]?.detail ?? {})).toBe(false)
  })

  it('REQ-026 says what is wrong and where', () => {
    const said = (body: string) => compose(body).errors.join()
    expect(said(`${talo}> typed | Käyn ___. | talossa | talo`)).toContain('no example says "Käyn talossa."')
    expect(said(`${talo}> typed | Asun ___. | talossa | pöytä`)).toContain('does not read "talossa" as pöytä')
    expect(said('# talot | talo | word | noun | A1.1 | house\nex: Talot ovat vanhoja. | - | The houses are old.\n> typed | ___ ovat vanhoja. | Talot | talo')).toBe('')
    expect(said(`${talo}colour: red\n> flip`)).toContain('"colour:" does not belong to a note')
    expect(said(talo)).toContain('no cards')
  })

  it('REQ-026 a form with two readings has to be chosen', () => {
    const body = '# saada | saada | word | verb | A1.2 | to get\nex: Hän sai kirjeen. | Se sai kirjeen. | He or she got a letter.\n> typed | Hän sai ___. | kirjeen | kirje'
    expect(compose(body).notes[0]?.cards[0]?.answer.features).toMatchObject({ SIJAMUOTO: 'omanto' })
    const kuusi = '# kuusi | kuusi | word | numeral | A1.1 | six\nex: Kello on kuusi. | - | It is six.\n> typed | Kello on ___. | kuusi | kuusi'
    const { errors, notes } = compose(kuusi)
    expect(errors.length === 0 ? notes[0]?.cards[0]?.answer.lemma : errors[0]).toMatch(/kuusi/)
  })
})
