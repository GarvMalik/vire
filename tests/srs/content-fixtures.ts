/** A small set of supplied content of the tests' own, written to a temporary folder. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Chapter, Pack, type ContentNote, type NoteCard } from '~/lib/shared/content'
import { tempDir } from './helpers'

export const card = (mode: 'flip' | 'typed' | 'decide', text: string, display: string): NoteCard => ({
  mode,
  prompt: { lang: 'fi', instruction: 'Answer', text, cue: null, gloss: null },
  answer: { lang: 'fi', display, accept: [display], reject: [], lemma: null, features: null, form: null, note: null, examples: [] },
})

export function note(key: string, lemma: string, extra: Partial<ContentNote> = {}): ContentNote {
  return {
    key,
    kind: 'word',
    lemma,
    pos: 'noun',
    cefr: 'A1.1',
    gloss: `gloss of ${lemma}`,
    detail: {
      nuance: null,
      spoken: lemma,
      forms: [{ label: 'genitive', form: `${lemma}n` }],
      examples: [{ standard: `Tässä on ${lemma}.`, spoken: `Täs on ${lemma}.`, regional: null, gloss: 'Here it is.' }],
      strength: null,
      register: null,
      collocations: [],
      near: [],
    },
    cards: [card('flip', lemma, `meaning of ${lemma}`), card('typed', `___ (${lemma})`, `${lemma}n`)],
    source: 'test',
    licence: 'own work',
    reviewStatus: 'reviewed',
    doubt: null,
    ...extra,
  }
}

export const chapter = (key: string, title: string, lemmas: string[]): Chapter => ({
  key,
  domain: 'verbs',
  title,
  cefr: 'A1.1',
  body: { idea: 'The idea.', sections: [{ heading: 'One', text: 'Text.', examples: [], table: null }], confusedWith: [] },
  notes: lemmas.map((lemma, i) => note(`${key}.n${i}`, lemma)),
  source: 'test',
  licence: 'own work',
  reviewStatus: 'reviewed',
  doubt: null,
})

export type Fixture = { chapters: Chapter[]; packs: Pack[] }

export function fixture(): Fixture {
  const a = chapter('fi.verbs.alpha', 'Alpha', ['talo', 'pöytä', 'kirja', 'tuoli', 'ikkuna', 'seinä'])
  const b = chapter('fi.verbs.beta', 'Beta', ['tuulivoimaturbiini', 'sää', 'syy', 'kuu', 'puu', 'maa'])
  a.body.confusedWith = [{ key: b.key, why: 'They look alike.' }]
  const pack: Pack = { key: 'fi.pack.home', track: 'fi', title: 'Home', intro: 'Words.', notes: [note('fi.pack.home.lamppu', 'lamppu')] }
  return { chapters: [a, b], packs: [pack] }
}

/** Writes (or rewrites) the folder. The order of `chapters` is the order of the manifest. */
export function writeContent(content: Fixture, dir = tempDir()): string {
  rmSync(join(dir, 'chapters'), { recursive: true, force: true })
  mkdirSync(join(dir, 'chapters'), { recursive: true })
  mkdirSync(join(dir, 'packs'), { recursive: true })
  const write = (name: string, value: unknown) => writeFileSync(join(dir, name), JSON.stringify(value))
  write('manifest.json', {
    chapters: content.chapters.map((c) => ({ key: c.key, domain: c.domain, title: c.title, cefr: c.cefr })),
    packs: content.packs.map((p) => ({ key: p.key, track: p.track, title: p.title, items: p.notes.length })),
  })
  content.chapters.forEach((c) => write(`chapters/${c.key}.json`, Chapter.parse(c)))
  content.packs.forEach((p) => write(`packs/${p.key}.json`, Pack.parse(p)))
  write('confusion.json', [{ key: 'fi.confusion.ab', title: 'A or B', members: content.chapters.slice(0, 2).map((c) => c.key) }])
  return dir
}
