/** What the drawer says. Neutral throughout, and a register is never called an error (DESIGN.md 4.3, 8). Pure. */
import type { StudyCard } from '~/lib/shared/study'

type Card = Pick<StudyCard, 'answer' | 'intervals'>

/** For an answer in the other register, or a regional one. `label` is the comparison's. */
export function differs({ answer }: Pick<StudyCard, 'answer'>, label: string | null = null): string {
  const asked = answer.register === 'spoken' ? 'spoken' : 'standard'
  if (label === 'regional form') return `That is a regional form, which is for recognising. This card asks for the ${asked} one.`
  return `That is the other register. This card asks for the ${asked} one.`
}

/** What the chosen cause did. Only a changed grade is called one. */
export function causeWords(cause: 'slip' | 'gap', changed: boolean, { intervals }: Card, long: (ms: number) => string): string {
  if (changed) return `Counted as Hard instead. Next in ${long(intervals[2])}.`
  return cause === 'slip' ? 'Noted as a slip.' : 'Noted.'
}

/** What a failed step is called. */
export const STEP_NAMES = {
  cause: 'Your choice',
  finish: 'This step',
  override: 'Taking the grade back',
  suspend: 'Suspending the card',
} as const
