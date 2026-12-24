import type { Track } from '~/lib/shared/card'
import { Forms } from './Forms'

/** A sentence in which `___` is the gap: a line to see, and the word "blank" to hear. */
export function Blanks({ text, lang }: { text: string; lang: Track }) {
  return text.split('___').map((part, i) => (
    <span key={i}>
      {i > 0 && (
        <>
          <span aria-hidden="true" className="gap-blank" />
          <span className="sr-only" lang="en">
            {' '}
            blank{' '}
          </span>
        </>
      )}
      <Forms text={part} lang={lang} />
    </span>
  ))
}
