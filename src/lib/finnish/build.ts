/** The sentence builder (R7.3.1): what is shown, and what is right. Pure; the check of a single form is passed in. */
import type { CardAnswer } from '~/lib/shared/card'
import type { BuildCheck, BuildExercise, BuiltSentence, Piece } from '~/lib/shared/practice'
import type { AnswerCheck } from '~/lib/shared/study'

/** What stands on a piece before anything is typed. */
export const shownText = (piece: Piece): string => piece.form?.base ?? piece.text

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** By the alphabet, so that the order says nothing, and turned on by one while it is a right answer. */
export function shownOrder(build: BuildExercise): number[] {
  let order = build.pieces.map((_, i) => i).sort((a, b) => {
    const [x, y] = [build.pieces[a], build.pieces[b]].map((p) => (p ? shownText(p) : ''))
    return (x ?? '').localeCompare(y ?? '', 'fi') || a - b
  })
  for (let turn = 0; turn < build.pieces.length && build.orders.some((right) => same(right, order)); turn++) order = [...order.slice(1), ...order.slice(0, 1)]
  return order
}

/** The sentence as it is written, for these pieces in this order. */
export function sentenceOf(build: BuildExercise, order: readonly number[] = build.orders[0] ?? [], textOf: (piece: number) => string = (i) => build.pieces[i]?.text ?? ''): string {
  const text = order.map(textOf).join(' ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${build.end}`
}

/** A base word as the answer of a typed card, so that both are checked by the same rules. */
export const answerOf = (form: NonNullable<Piece['form']>): CardAnswer => ({
  lang: 'fi', display: form.accept[0] ?? '', accept: form.accept, reject: form.reject, lemma: form.lemma, features: form.features, form: null, note: null, examples: [],
})

/** Null if a piece is missing, used twice, or has no form typed: that is not an answer yet. */
export function checkBuild(build: BuildExercise, given: BuiltSentence, check: (answer: CardAnswer, typed: string) => AnswerCheck): BuildCheck | null {
  if (given.length !== build.pieces.length || new Set(given.map((g) => g.piece)).size !== given.length) return null
  const forms: BuildCheck['forms'] = []
  for (const { piece, form } of given) {
    const asked = build.pieces[piece]
    if (!asked) return null
    if (!asked.form) continue
    if (form === null || form.trim() === '') return null
    forms.push({ piece, check: check(answerOf(asked.form), form) })
  }
  const knownOrder = build.orders.some((order) => same(order, given.map((g) => g.piece)))
  const otherwise = build.otherwise?.find(({ order }) => same(order, given.map((g) => g.piece)))?.reason ?? null
  return { right: knownOrder && forms.every((f) => f.check.verdict === 'match'), knownOrder, otherwise, forms }
}
