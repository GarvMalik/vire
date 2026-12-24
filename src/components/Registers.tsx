import type { ReactNode } from 'react'
import type { Example, Register, Track } from '~/lib/shared/card'

/**
 * A sentence in its two registers, side by side from 640px, with their names written out. A sentence
 * with no spoken form stands alone. `active` is the register in ink; neither one is the correct one.
 */
export function Registers({
  example,
  lang,
  active = 'standard',
  tools,
  first,
}: {
  example: Example
  lang: Track
  active?: Register
  tools?: (text: string, register: Register, name: string) => ReactNode
  /** The side that `A` plays before anything else on the page. */
  first?: Register | undefined
}) {
  if (!example.spoken) {
    return (
      <div data-say-scope>
        <p lang={lang} className="max-w-measure type-reading">
          {example.standard}
        </p>
        {tools?.(example.standard, 'standard', 'the sentence')}
      </div>
    )
  }
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      {(
        [
          ['standard', 'Standard', example.standard, 'border-fjord'],
          ['spoken', 'Spoken', example.spoken, 'border-ochre'],
        ] as const
      ).map(([register, label, text, rule]) => (
        <div key={register} data-say-scope={first === register ? 'first' : ''} className={`border-l-2 pl-3 ${rule}`}>
          <dt className="type-data text-ink-muted">{label}</dt>
          <dd lang={lang} className={`type-reading ${active === register ? 'text-ink' : 'text-ink-muted'}`}>
            {text}
          </dd>
          {tools && <dd>{tools(text, register, `the ${register} sentence`)}</dd>}
        </div>
      ))}
    </dl>
  )
}
