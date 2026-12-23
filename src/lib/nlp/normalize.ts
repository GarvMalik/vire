/** The offline half of answer checking (architecture.md section 5, steps 1 to 3; REQ-010). */
import type { CardAnswer } from '~/lib/shared/card'
import type { AnswerCheck } from '~/lib/shared/study'

/** NFC, lower case, straight apostrophes, single spaces, no outer spaces, no final punctuation. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/[\s.,;:!?…]+$/u, '')
    .replace(/[’ʼ]/gu, "'")
    .replace(/\s+/gu, ' ')
}

const undot = (text: string) => text.replaceAll('ä', 'a').replaceAll('ö', 'o')

/** True when two answers differ, and only in ä against a or ö against o. They are different letters. */
export function differsOnlyInDots(a: string, b: string): boolean {
  const [x, y] = [normalize(a), normalize(b)]
  return x !== y && undot(x) === undot(y)
}

export const DOTS_REASON = 'Only the dots differ. ä and a, and ö and o, are different letters.'

/** Checks against the card's own lists. A rejected form wins over an accepted one. */
export function checkListed(answer: CardAnswer, typed: string): Omit<AnswerCheck, 'comparison'> {
  const given = normalize(typed)

  const rejected = answer.reject.find((entry) => normalize(entry.text) === given)
  if (rejected) return { verdict: 'mismatch', matched: null, reason: rejected.reason }

  const matched = answer.accept.find((form) => normalize(form) === given)
  if (matched !== undefined) return { verdict: 'match', matched, reason: null }

  const dots = answer.accept.some((form) => differsOnlyInDots(form, typed))
  return { verdict: 'mismatch', matched: null, reason: dots ? DOTS_REASON : null }
}
