/** The test clips of R7.1.7. */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { readContent } from '~/content/read.server'
import { audition, CLIPS } from '../../scripts/audio-audition'
import { fakeProgram, m4a } from './helpers'

it('R7.1.7 there are 20 Finnish clips, half of them spoken, and 10 English, half of them American', () => {
  const count = (group: string) => CLIPS.filter((c) => c.group === group).length
  expect(['Finnish, standard', 'Finnish, spoken', 'English, British', 'English, American'].map(count)).toEqual([10, 10, 5, 5])
  expect(new Set(CLIPS.map((c) => c.name)).size).toBe(30)
})

it('R7.1.7 every Finnish pair is one of the course, and the spoken half is read from its spoken spelling', () => {
  const { chapters, packs } = readContent(join(import.meta.dirname, '../../src/content')).content
  const pairs = new Set([...chapters, ...packs].flatMap((f) => f.notes.flatMap((n) => n.detail.examples.map((e) => `${e.standard} | ${e.spoken}`))))
  const finnish = CLIPS.filter((c) => c.say.lang === 'fi')
  for (let i = 0; i < finnish.length; i += 2) {
    const [standard, spoken] = [finnish[i]!.say.text, finnish[i + 1]!.say.text]
    expect(standard).not.toBe(spoken)
    expect(pairs).toContain(`${standard} | ${spoken}`)
  }
})

it('R7.1.7 the clips and their page go to a folder of their own, in the right accents', async () => {
  const root = mkdtempSync(join(tmpdir(), 'vire-audition-test-'))
  const { folder, made, silent } = await audition({ env: {}, say: fakeProgram(root, 'say', m4a, ['Samantha (English (US)) en_US    # Hello!']) })
  try {
    expect(silent).toEqual([])
    expect(made).toHaveLength(30)
    expect(dirname(folder)).toBe(tmpdir())
    expect(made.map((m) => m.voice)).toEqual([...Array<string>(20).fill('Satu'), ...Array<string>(5).fill('Daniel'), ...Array<string>(5).fill('Samantha')])
    expect(made.every((m) => existsSync(join(folder, m.file)))).toBe(true)
    expect(readdirSync(folder)).toContain('index.html')
    expect(readFileSync(join(folder, 'index.html'), 'utf8').match(/<audio /g)).toHaveLength(30)
  } finally {
    rmSync(folder, { recursive: true, force: true })
    rmSync(root, { recursive: true, force: true })
  }
})
