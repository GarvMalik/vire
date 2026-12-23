import { beforeAll, describe, expect, it } from 'vitest'
import { readContent } from '../../src/content/read.server'
import { checkAnswer } from '../../src/lib/nlp/check-answer'
import { loadAnalyzer, type FinnishAnalyzer } from '../../src/lib/nlp/finnish-analyzer'

const { chapters, packs } = readContent('src/content').content
const typed = [...chapters, ...packs].flatMap((group) =>
  group.notes.flatMap((note) => note.cards.flatMap((card, i) => (card.mode === 'typed' ? [{ id: `${note.key} card ${i}`, card }] : []))),
)
const card = (key: string, i: number) => {
  const found = typed.find((t) => t.id === `${key} card ${i}`)
  if (!found) throw new Error(`no typed card ${i} on ${key}`)
  return found.card.answer
}

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})

const verdict = (answer: ReturnType<typeof card>, text: string) => checkAnswer(answer, text, analyzer).verdict

describe('the supplied typed cards', () => {
  it('REQ-010 accept every form they list', () => {
    const refused = typed.flatMap(({ id, card: c }) => c.answer.accept.filter((form) => verdict(c.answer, form) !== 'match').map((form) => `${id}: ${form}`))
    expect(typed.length).toBeGreaterThan(0)
    expect(refused).toEqual([])
  })

  it('REQ-010 refuse every form they reject, with its reason', () => {
    const wrong = typed.flatMap(({ id, card: c }) =>
      c.answer.reject
        .filter((entry) => {
          const result = checkAnswer(c.answer, entry.text, analyzer)
          return result.verdict !== 'mismatch' || result.reason !== entry.reason
        })
        .map((entry) => `${id}: ${entry.text}`),
    )
    expect(wrong).toEqual([])
  })

  it.each<[string, number, string[]]>([
    ['fi.spoken-words.duuni', 1, ['duunissa', 'duunis']],
    ['fi.spoken-words.jalkkari', 1, ['jälkkäriksi', 'jälkkäriks', 'jälkkärinä']],
    ['fi.spoken.pronouns.ma', 0, ['mä', 'mää']],
    ['fi.spoken.pronouns.sa', 0, ['sä', 'sää']],
    ['fi.nouns.gradation.tehdas', 0, ['tehtaalla', 'tehtaassa']],
    ['fi.nouns.gradation.hammas', 1, ['hampaat', 'hampaani']],
    ['fi.rections.from.kiittaa', 0, ['avusta', 'avustasi', 'avustanne']],
    ['fi.core.ystava', 1, ['ystävän', 'ystäväni']],
    ['fi.verbs.type-1.puhua', 0, ['puhun', 'minä puhun']],
    ['en.precision.warrant', 0, ['warrants', 'warranted']],
    ['fi.object.decision.amount', 1, ['omenoita', 'omenia']],
  ])('REQ-010 %s card %i takes the answers the second reading found missing', (key, i, forms) => {
    expect(forms.filter((form) => verdict(card(key, i), form) !== 'match')).toEqual([])
  })

  it.each<[string, number, string]>([
    ['fi.spoken.pronouns.ma', 0, 'mie'],
    ['fi.core.voida', 0, 'voiko'],
    ['fi.spoken-words.duuni', 1, 'töissä'],
    ['fi.spoken-words.roskis', 1, 'roskiin'],
  ])('REQ-010 %s card %i says why %s is not the answer', (key, i, form) => {
    const result = checkAnswer(card(key, i), form, analyzer)
    expect(result.verdict).toBe('mismatch')
    expect(result.reason).toBeTruthy()
  })

  it('REQ-010 marks every typed answer of the spoken chapters as speech, unless the card asks for the standard form', () => {
    const wrong = typed.filter((t) => t.id.startsWith('fi.spoken.') && (t.card.answer.register === 'spoken') === /standard/u.test(t.card.prompt.instruction)).map((t) => t.id)
    expect(wrong).toEqual([])
  })
})
