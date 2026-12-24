/** What the exercises of a chapter say about an answer. No praise, and Finnish order is never called wrong. Pure. */
import type { AnswerCheck } from '~/lib/shared/study'
import type { BuildCheck, BuildExercise, BuiltSentence } from '~/lib/shared/practice'

/** What is still to do before the sentence can be checked, or null. */
export function missing(build: BuildExercise, placed: BuiltSentence): string | null {
  const left = build.pieces.length - placed.length
  if (left > 0) return left === 1 ? 'One piece is not in the sentence yet.' : `${left} pieces are not in the sentence yet.`
  const empty = placed.find((p) => p.form?.trim() === '')
  return empty ? `*${build.pieces[empty.piece]?.form?.base}* still needs its form.` : null
}

/** What is wrong with one form: its own reason, or what differs. */
export function gapRemark(found: AnswerCheck, typed: string): string {
  const why = found.reason ?? found.comparison?.label ?? null
  // An asterisk would mark a form, so one that was typed is shown with its twin.
  return `*${typed.trim().replaceAll('*', '∗')}* is not the form that fits here.${why ? ` ${why.charAt(0).toUpperCase()}${why.slice(1)}${/[.!?]$/u.test(why) ? '' : '.'}` : ''}`
}

/** One line for each thing that is not as expected: the forms, and then the order. */
export function remarks(check: BuildCheck, placed: BuiltSentence): string[] {
  const forms = check.forms.flatMap(({ piece, check: found }) => {
    if (found.verdict === 'match') return []
    return [gapRemark(found, placed.find((p) => p.piece === piece)?.form ?? '')]
  })
  if (check.knownOrder) return [...forms, 'The order is right.']
  const order = check.otherwise ? `This order is Finnish, but it says something else. ${check.otherwise}` : 'Vire does not know this order. Finnish order is free, so it can still be right. Compare it with the answer.'
  return forms.length > 0 ? [...forms, order] : ['Every form is right.', order]
}
