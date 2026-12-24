import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadAnalyzer, type FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { Manifest, Pack } from '~/lib/shared/content'
import { readContent } from '../../src/content/read.server'
import { composePack } from '../../scripts/compose-content'
import { validateContent } from '../../scripts/validate-finnish'

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})
const manifest = Manifest.parse(JSON.parse(readFileSync('src/content/manifest.json', 'utf8')))
const compose = (body: string, key = 'fi.pack.core') => {
  const { pack, errors } = composePack([{ name: 'a.txt', text: `key: ${key}\nprefix: ${key.replace('.pack', '')}\nintro: Words.\n${body}`, readers: () => new Set(['early-ai'] as const) }], manifest, analyzer)
  return { errors: errors.join('\n'), notes: errors.length > 0 ? [] : Pack.parse(pack).notes }
}
const talo = '# talo | talo | word | noun | A1.1 | house\nex: Minä asun talossa. | Mä asun talossa. | I live in a house.\nex: Talo on vanha. | Talo on vanha. | The house is old.\n'
const word = '# warrant | warrant | word | verb | C1 | to justify\nex: This warrants study. | - | -\n'
const upgrade = '> upgrade | This is reason to look. | This warrants a look. / This warrants attention.\ninstruction: Make it formal\nrule: One verb.\n'

describe('REQ-006 register cards and sentence upgrades', () => {
  it('REQ-011 takes both sides of a register card from an example of the note', () => {
    const [note] = compose(`${talo}> flip\n> register | Minä asun talossa. | Mä asun talossa.\nto: spoken\n> register | Mä asun talossa. | Minä asun talossa.\nto: standard`).notes
    expect(note?.cards[1]).toMatchObject({ mode: 'register', prompt: { instruction: 'Say it as you would in everyday speech', gloss: 'I live in a house.' }, answer: { lang: 'fi', register: 'spoken' } })
    expect(note?.cards[2]).toMatchObject({ prompt: { instruction: 'Write it in standard Finnish', text: 'Mä asun talossa.' }, answer: { register: 'standard', display: 'Minä asun talossa.' } })
  })

  it('REQ-011 refuses a pair that is no example, or is the same in both registers', () => {
    expect(compose(`${talo}> register | Minä asun talossa. | Mä oon talossa.\nto: spoken`).errors).toContain('no example of the note')
    expect(compose(`${talo}> register | Talo on vanha. | Talo on vanha.\nto: spoken`).errors).toContain('the same in both registers')
    expect(compose(`${talo}> register | Minä asun talossa. | Mä asun talossa.`).errors).toContain('to: spoken')
  })

  it('REQ-006 an upgrade has 2 to 4 model answers, an aim and a rule', () => {
    expect(compose(`${word}${upgrade}`, 'en.pack.precision').notes[0]?.cards[0]).toMatchObject({ mode: 'upgrade', answer: { accept: ['This warrants a look.', 'This warrants attention.'] } })
    expect(compose(`${word}${upgrade.replace(' / This warrants attention.', '')}`, 'en.pack.precision').errors).toContain('2 to 4')
    expect(compose(`${word}${upgrade.replace('instruction: Make it formal\n', '')}`, 'en.pack.precision').errors).toContain('instruction')
  })

  it('REQ-006 the later modes go last, so that earlier cards keep their places', () => {
    expect(compose(`${talo}> register | Minä asun talossa. | Mä asun talossa.\nto: spoken\n> flip`).errors).toContain('go last')
  })

  it('REQ-006 the supplied course has at least 80 register cards, both ways, and 60 upgrades', () => {
    const { chapters, packs } = readContent('src/content').content
    const notes = [...chapters, ...packs].flatMap((g) => g.notes)
    const cards = notes.flatMap((n) => n.cards)
    const register = cards.filter((c) => c.mode === 'register')
    expect(register.length).toBeGreaterThanOrEqual(80)
    for (const to of ['spoken', 'standard']) expect(register.filter((c) => c.answer.register === to).length).toBeGreaterThanOrEqual(40)
    expect(cards.filter((c) => c.mode === 'upgrade').length).toBeGreaterThanOrEqual(60)
  })

  it('REQ-011 the content check refuses a register card whose answer is not the other register', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vire-register-'))
    try {
      cpSync('src/content', dir, { recursive: true })
      const file = join(dir, 'chapters/spoken/short-verbs.json')
      const text = readFileSync(file, 'utf8')
      const chapter = JSON.parse(text) as { notes: { cards: { mode: string; answer: { display: string; accept: string[] } }[] }[] }
      const card = chapter.notes.flatMap((n) => n.cards).find((c) => c.mode === 'register')
      if (!card) throw new Error('no register card')
      card.answer.accept.push('Mä olen koulussa.')
      card.answer.display = 'Mä olen koulussa.'
      writeFileSync(file, JSON.stringify(chapter))
      const messages = validateContent(dir, analyzer).problems.map((p) => p.message)
      expect(messages).toContain('the sentence and its answer are not the two registers of an example')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
