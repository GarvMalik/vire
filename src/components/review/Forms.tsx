import { Fragment } from 'react'
import { splitForms, type Track } from '~/lib/shared/card'
import { plainGloss } from './format'

/**
 * Text in which `*form*` marks a cited word form. The form gets the card's language, and in running text
 * italics, as in a grammar book. A word never breaks across lines, where a break would read as a morpheme
 * boundary. A cited phrase or sentence breaks between its words, or it would run off a narrow screen.
 */
export function Forms({ text, lang, italic = true }: { text: string; lang: Track; italic?: boolean }) {
  return splitForms(text).map((part, i) => {
    if (!part.form) return part.text
    return italic ? (
      <i key={i} lang={lang} className="cited">
        <Whole text={part.text} />
      </i>
    ) : (
      <span key={i} lang={lang}>
        <Whole text={part.text} />
      </span>
    )
  })
}

/** No Finnish form in the course comes near this. What is longer was typed, and has to break to stay on the page. */
const LONGEST_WORD = 30

function Whole({ text }: { text: string }) {
  return text.split(' ').map((word, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className={word.length > LONGEST_WORD ? undefined : 'whitespace-nowrap'}>{word}</span>
    </Fragment>
  ))
}

/** A gloss, in single curly quotes once, with curly apostrophes. */
export function Gloss({ text, lang }: { text: string; lang: Track }) {
  return (
    <>
      ‘<Forms text={plainGloss(text)} lang={lang} />’
    </>
  )
}
