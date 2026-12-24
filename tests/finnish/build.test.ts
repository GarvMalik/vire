import { beforeAll, describe, expect, it } from 'vitest'
import { readContent } from '~/content/read.server'
import { checkBuild, sentenceOf, shownOrder, shownText } from '~/lib/finnish/build'
import { checkAnswer } from '~/lib/nlp/check-answer'
import { loadAnalyzer, type FinnishAnalyzer } from '~/lib/nlp/finnish-analyzer'
import type { BuildExercise, BuiltSentence } from '~/lib/shared/practice'

let analyzer: FinnishAnalyzer
beforeAll(async () => {
  analyzer = await loadAnalyzer()
})
const { content } = readContent('src/content')
const exercises = content.chapters.flatMap((c) => c.body.sections.flatMap((s) => s.exercises ?? []))
const builds = exercises.filter((e): e is BuildExercise => e.kind === 'build')
const gaps = exercises.filter((e) => e.kind !== 'build')

const given = (build: BuildExercise, order: readonly number[] = build.orders[0] ?? [], form?: string): BuiltSentence =>
  order.map((piece) => ({ piece, form: build.pieces[piece]?.form ? (form ?? build.pieces[piece].text) : null }))
const check = (build: BuildExercise, pieces: BuiltSentence, by: FinnishAnalyzer | null = analyzer) => checkBuild(build, pieces, (answer, typed) => checkAnswer(answer, typed, by))

describe('R7.3.1 the sentence builder', () => {
  it('R7.3.1 has six sentences in each of the five chapters', () => {
    const per = content.chapters.map((c) => ({ key: c.key, n: c.body.sections.flatMap((s) => s.exercises ?? []).filter((e) => e.kind === 'build').length })).filter(({ n }) => n > 0)
    expect(per.map(({ key, n }) => `${key} ${n}`).sort()).toEqual(['fi.object.decision 6', 'fi.sentences.existential 6', 'fi.sentences.necessity 6', 'fi.sentences.possession 6', 'fi.sentences.tunneverbit 6'])
  })

  it('R7.3.4 has at least three sentences in every section that explains an item', () => {
    const thin = content.chapters.flatMap((c) => c.body.sections.filter((s) => s.items && (s.exercises ?? []).length < 3).map((s) => `${c.key}: ${s.heading}`))
    expect(thin).toEqual([])
  })

  it('R7.3.1 accepts every listed order of every sentence, with every accepted form, also without the analyser', () => {
    for (const build of builds) {
      for (const order of build.orders) expect(check(build, given(build, order)), sentenceOf(build, order)).toMatchObject({ right: true, knownOrder: true, otherwise: null })
      expect(check(build, given(build), null)?.right, build.slug).toBe(true)
      for (const [piece, { form }] of build.pieces.entries()) {
        for (const accept of form?.accept ?? []) expect(check(build, given(build).map((g) => (g.piece === piece ? { ...g, form: accept } : g)))?.right, accept).toBe(true)
      }
    }
  })

  it('R7.3.1 says that only a form is wrong, which one, and why', () => {
    for (const build of builds) {
      for (const [piece, { form }] of build.pieces.entries()) {
        for (const wrong of [...(form?.reject ?? []).map((r) => r.text), ...(form ? [`${form.base}xx`] : [])]) {
          const result = check(build, given(build).map((g) => (g.piece === piece ? { ...g, form: wrong } : g)))
          expect(result, `${build.slug}: ${wrong}`).toMatchObject({ right: false, knownOrder: true })
          expect(result?.forms.filter((f) => f.check.verdict === 'mismatch').map((f) => f.piece)).toEqual([piece])
          const reason = form?.reject.find((r) => r.text === wrong)?.reason
          if (reason) expect(result?.forms.find((f) => f.piece === piece)?.check.reason).toBe(reason)
        }
      }
    }
  })

  it('R7.3.1 says that only the order is unknown, and what an order says instead when that is known', () => {
    for (const build of builds) {
      expect(check(build, given(build, shownOrder(build))), build.slug).toMatchObject({ right: false, knownOrder: false })
      expect(check(build, given(build, shownOrder(build)))?.forms.every((f) => f.check.verdict === 'match')).toBe(true)
      for (const { order, reason } of build.otherwise ?? []) expect(check(build, given(build, order))).toMatchObject({ right: false, otherwise: reason })
    }
    expect(builds.some((b) => b.otherwise)).toBe(true)
  })

  it('R7.3.1 shows the pieces in no right order, and a base word instead of its form', () => {
    for (const build of builds) {
      const shown = shownOrder(build)
      expect([...shown].sort()).toEqual(build.pieces.map((_, i) => i))
      expect(build.orders.map(String)).not.toContain(String(shown))
      for (const piece of build.pieces) if (piece.form) expect(piece.form.accept).not.toContain(shownText(piece))
    }
  })

  it('R7.3.1 a sentence with a piece missing, used twice, unknown or empty is not an answer', () => {
    const build = builds.find((b) => b.pieces.some((p) => p.form)) as BuildExercise
    const all = given(build)
    expect(check(build, all.slice(1))).toBeNull()
    expect(check(build, all.map((g) => ({ ...g, piece: 0 })))).toBeNull()
    expect(check(build, all.map((g, i) => (i === 0 ? { ...g, piece: 8 } : g)))).toBeNull()
    expect(check(build, all.map((g) => ({ ...g, form: g.form === null ? null : ' ' })))).toBeNull()
  })
})

describe('R7.3.3 the gaps to fill', () => {
  it('R7.3.3 stand after each section of the five chapters', () => {
    for (const key of ['fi.verbs.past', 'fi.nouns.basic-forms', 'fi.nouns.plural-stem', 'fi.nouns.gradation', 'fi.sentences.substitutes-reported']) {
      const sections = content.chapters.find((c) => c.key === key)?.body.sections ?? []
      expect(sections.map((s) => (s.exercises ?? []).filter((e) => e.kind === 'try').length), key).toEqual(sections.map(() => 1))
    }
  })

  it('R7.3.3 accept their own answers and refuse what is marked as wrong, with its reason', () => {
    expect(['try', 'more'].map((kind) => gaps.filter((e) => e.kind === kind).length)).toEqual([15, 44])
    for (const { slug, answer } of gaps) {
      for (const form of answer.accept) expect(checkAnswer(answer, form, analyzer).verdict, `${slug}: ${form}`).toBe('match')
      for (const { text, reason } of answer.reject) expect(checkAnswer(answer, text, analyzer), `${slug}: ${text}`).toMatchObject({ verdict: 'mismatch', reason })
    }
  })

  it('R7.3.4 every item of the ten chapters stands under one section or under none on purpose', () => {
    const ten = content.chapters.filter((c) => c.body.sections.some((s) => s.items))
    expect(ten).toHaveLength(10)
    const none = ten.flatMap((c) => c.notes.map((n) => n.key).filter((key) => !c.body.sections.some((s) => s.items?.includes(key))))
    expect(none.sort()).toEqual([
      'fi.nouns.plural-stem.kiharoita-vs-kiharia', 'fi.sentences.necessity.tykata-vs-pitaa', 'fi.sentences.possession.kipu-sarkee', 'fi.sentences.possession.kipu-sattuu',
      'fi.sentences.substitutes-reported.finaalirakenne-akseen', 'fi.sentences.substitutes-reported.temporaalirakenne-tua',
    ])
  })
})
