import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseReadingLog, readersOf, staleLines } from '../../scripts/reading-log'
import { exercisesOf, readingSheet, toRead } from '../../scripts/reading-sheet'
import { readContent } from '~/content/read.server'

const source = readFileSync('curriculum/reading-log.txt', 'utf8')
const { content } = readContent('src/content')
const all = [...content.chapters, ...content.packs].flatMap((c) => c.notes)
const notes = new Map(all.map((n) => [n.key, n]))
const exercises = exercisesOf(content.chapters)

describe('R7.2.4 who has read what', () => {
  it('R7.2.4 reads a line, and says what is wrong with one', () => {
    const { log, errors } = parseReadingLog('// a note\n2026-12-24 | person | packs/a/b | only x y | Fine.\n2026-12-24 | ai | packs/a/b | except x\n2026-12-23 | early-ai | chapters/c | only (text) z\n')
    expect(errors).toEqual([])
    expect([...readersOf(log, 'packs/a/b', 'x')]).toEqual(['person'])
    expect([...readersOf(log, 'packs/a/b', 'y')]).toEqual(['person', 'ai'])
    expect([...readersOf(log, 'packs/a/b', 'z')]).toEqual(['ai'])
    // A list of single items does not cover the chapter's own text.
    expect([...readersOf(log, 'packs/a/b', null)]).toEqual(['ai'])
    expect([...readersOf(log, 'chapters/c', null)]).toEqual(['early-ai'])
    expect([...readersOf(log, 'chapters/c', 'added-later')]).toEqual([])
    expect(staleLines(log, new Map([['packs/a/b', new Set(['x', 'y'])]]))).toEqual(['line 4: there is no curriculum/chapters/c.txt'])
    expect(staleLines(log, new Map([['packs/a/b', new Set(['x'])], ['chapters/c', new Set(['z'])]]))).toEqual(['line 2: packs/a/b has no item "y"'])
  })

  it.each([
    ['today | person | a | all', 'starts with a day'],
    ['2026-12-24 | Matti | a | all', 'the reader is'],
    ['2026-12-25 | early-ai | a | all', 'early-ai is for readings up to'],
    ['2026-12-24 | early-ai | a | all', 'early-ai names what was read'],
    ['2026-12-24 | person | a | most', 'says what was read'],
    ['2026-12-24 | person | a | only', 'names no items'],
    ['2026-12-24 | person | a | all x', 'names no items'],
  ])('R7.2.4 refuses "%s"', (line, message) => {
    expect(parseReadingLog(line).errors.join()).toContain(message)
  })

  it('R7.2.4 the course: no item of Phase 6.4 or later is reviewed without a person, and only an item in doubt has a question', () => {
    const { log, errors } = parseReadingLog(source)
    expect(errors).toEqual([])
    const wait = all.filter((n) => n.reviewStatus === 'needs-review')
    // Closed for good: 1,731 items were read by an AI before Phase 7.2 and have not changed since.
    const early = all.filter((n) => n.reviewStatus === 'reviewed' && n.detail.readBy === undefined)
    expect(early.length).toBeLessThanOrEqual(1731)
    expect(log.filter((r) => r.reader === 'early-ai' && /tunneverbit|adpositions|ut-nut|osma|20-tampere|campus|short-forms|50-minimal|40-c2/.test(r.file))).toEqual([])
    // The Finnish page says "No Finnish speaker has read it yet." Change that line of FinnishScreen.tsx with the first such reading.
    expect(log.filter((r) => r.reader === 'person' && r.file.startsWith('chapters/'))).toEqual([])
    expect(wait.filter((n) => n.doubt !== null).length).toBeLessThan(30)
  })

  it('R7.2.4 the sheet holds what no person has read, and nothing in an item can break out of the page', () => {
    const { log } = parseReadingLog(source)
    const unread = toRead('curriculum', notes, exercises, log, { track: 'fi', unread: true })
    expect(unread.length).toBeGreaterThanOrEqual(177)
    expect(unread.every((i) => 'exercise' in i || i.note.reviewStatus === 'needs-review')).toBe(true)
    // Every sentence of the exercises is on it (REQ-035).
    expect(unread.filter((i) => 'exercise' in i)).toHaveLength(exercises.size)
    expect(toRead('curriculum', notes, exercises, log, { track: 'fi', unread: false }).length).toBeGreaterThan(unread.length)
    const one = unread.find((i) => 'note' in i)
    const page = readingSheet([{ ...one!, note: { ...one!.note, lemma: '</article><script>alert(1)</script>' } }], 'fi')
    expect(page).not.toContain('<script>alert')
    // Every kind of item: conversations, choices, pictures.
    for (const track of ['fi', 'en'] as const) {
      const every = toRead('curriculum', notes, exercises, log, { track, unread: false })
      expect(readingSheet(every, track).split('<article').length - 1).toBe(every.length)
    }
    expect(page).toContain('lang="fi"')
  })
})
