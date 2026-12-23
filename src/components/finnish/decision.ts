/**
 * The object decision tree of `fi.object.decision`. The first three questions and their examples are
 * the rows of the chapter's table of steps, so the chapter stays the one place that says them. The
 * fourth chooses the shape of the total object, as the chapter's next section does.
 */
import type { ChapterBody, ReferenceTable } from '~/lib/shared/content'

export const DECISION_KEY = 'fi.object.decision'

export type Step = { question: string; example: string | null; yes: string | null; no: string | null }

/** The table of steps, if this chapter is the decision chapter and still has one. */
export const decisionTable = (key: string | null, body: ChapterBody | null): ReferenceTable | null =>
  key === DECISION_KEY ? (body?.sections.map((s) => s.table).find((t) => t?.rows.length === 4) ?? null) : null

export function decisionSteps(table: ReferenceTable): Step[] {
  const asked: Step[] = table.rows.slice(0, 3).map((row) => ({ question: row[1] ?? '', example: row[3] ?? null, yes: 'Partitive object.', no: null }))
  return [
    ...asked,
    {
      question: 'Is the object plural, or a personal pronoun?',
      example: null,
      yes: 'Total object. A plural ends in *-t*, and a personal pronoun takes its accusative: *autot*, *hänet*.',
      no: 'Total object in the singular. It ends in *-n* when the verb has a subject to agree with, and stays bare in the passive, after verbs of necessity and in an imperative to *sinä*, *te* or *me*.',
    },
  ]
}

/** Where the answers lead: the outcome, or the number of the question now open. */
export function walk(steps: Step[], answers: boolean[]): { open: number | null; result: string | null } {
  for (const [i, yes] of answers.entries()) {
    const result = steps[i]?.[yes ? 'yes' : 'no'] ?? null
    if (result !== null) return { open: null, result }
  }
  return answers.length < steps.length ? { open: answers.length, result: null } : { open: null, result: null }
}
