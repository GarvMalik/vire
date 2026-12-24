import type { Ref } from 'react'
import type { Example, Register, RuleNote } from '~/lib/shared/card'
import type { StudyCard } from '~/lib/shared/study'
import { Registers } from '../Registers'
import { useSettings } from '../shell/settings'
import { Dialogue, Line } from '../ui/Dialogue'
import { Picture } from '../ui/Picture'
import { differs } from '../remediation/words'
import { Forms, Gloss } from './Forms'
import { promptType } from './format'
import type { Typed } from './machine'

/** Rendered only after reveal (REQ-006). Nothing from `card.answer` appears anywhere else. */
export function Answer({ card, typed, register, ref }: { card: StudyCard; typed: Typed | null; register: Register; ref: Ref<HTMLDivElement> }) {
  const { answer } = card
  const { regionalNotes } = useSettings()
  const regional = regionalNotes ? answer.examples.flatMap((e) => (e.regional ? [e.regional] : [])) : []

  // A rewrite shows every model answer, and a register card the other accepted sentences.
  const listed = card.mode === 'upgrade' || card.mode === 'register'
  const models = listed ? [...new Set([answer.display, ...answer.accept])] : [answer.display]
  const others = models.slice(1)
  // The two registers of the sentence in the question, side by side.
  const pair: Example | null =
    card.mode === 'register' && answer.register
      ? answer.register === 'spoken'
        ? { standard: card.prompt.text, spoken: answer.display, regional: null, gloss: null }
        : { standard: answer.display, spoken: card.prompt.text, regional: null, gloss: null }
      : null
  // A conversation shows its answers with their two registers and English, so they are not listed again.
  const talk = card.prompt.turns !== undefined
  const examples = talk ? [] : pair ? answer.examples.filter((e) => e.standard !== pair.standard) : answer.examples

  return (
    <>
      <div className="flex items-start gap-4 sm:gap-6">
        <div ref={ref} tabIndex={-1} data-quiet-focus role="region" aria-labelledby="answer-label answer-text" className="min-w-0 flex-1">
          <span id="answer-label" className="sr-only">
            Answer
          </span>
          {card.mode === 'upgrade' ? (
            <Rewrite card={card} typed={typed} models={models} register={register} />
          ) : typed ? (
            <Comparison card={card} typed={typed} />
          ) : (
            <>
              <p id="answer-text" lang={answer.lang} className={promptType(answer.display)}>
                {answer.display}
              </p>
              {answer.form && <FormLine text={answer.form} lang={card.track} />}
            </>
          )}
        </div>
        {card.picture && !card.prompt.picture && <Picture name={card.picture} />}
      </div>
      {card.prompt.audio && card.prompt.audio !== answer.display && (
        <div className="mt-4">
          <p className="type-data text-ink-subtle">You heard</p>
          <p lang={card.track} className="type-reading">
            {card.prompt.audio}
          </p>
        </div>
      )}
      {card.mode === 'register' && others.length > 0 && (
        <div className="mt-4">
          <p className="type-data text-ink-subtle">Also accepted</p>
          {others.map((text) => (
            <p key={text} lang={answer.lang} className="type-reading">
              {text}
            </p>
          ))}
        </div>
      )}
      {pair && (
        <div className="mt-8 border-t border-border pt-4">
          <Registers example={pair} lang={card.track} active={register} />
        </div>
      )}
      {answer.turns && answer.turns.length > 0 && (
        <div className="mt-8 border-t border-border pt-4">
          <p className="mb-3 type-data text-ink-subtle">And then</p>
          <Dialogue turns={answer.turns} register={register} from={(card.prompt.turns?.length ?? 0) + 2} label="How the conversation goes on" />
        </div>
      )}
      {answer.note && <Note note={answer.note} lang={card.track} />}
      {examples.length > 0 && (
        <div className="mt-8 flex flex-col gap-6">
          {examples.map((example) => (
            <Pair key={example.standard} example={example} lang={card.track} register={register} />
          ))}
        </div>
      )}
      {regional.length > 0 && (
        <div className="mt-8 border-t border-border pt-4">
          <h3 className="type-heading">Heard around Tampere</h3>
          <p className="type-body text-ink-muted">For listening. Not needed in YKI answers.</p>
          {regional.map((line) => (
            <p key={line} lang="fi" className="mt-2 type-reading">
              {line}
            </p>
          ))}
        </div>
      )}
    </>
  )
}

/** The learner's version above the model answers. No verdict: the learner grades. */
function Rewrite({ card, typed, models, register }: { card: StudyCard; typed: Typed | null; models: string[]; register: Register }) {
  const { answer } = card
  return (
    <>
      {typed && (
        <div className="mb-6">
          <p className="type-data text-ink-subtle">{card.prompt.turns ? 'Your answer' : 'Your version'}</p>
          <p lang={answer.lang} className="whitespace-pre-wrap type-reading">
            {typed.text}
          </p>
        </div>
      )}
      <p className="type-data text-ink-subtle">{card.prompt.turns ? 'You could say' : models.length === 1 ? 'Model answer' : 'Model answers'}</p>
      <ul id="answer-text" className="flex flex-col gap-3">
        {models.map((text, i) => {
          // An answer the learner has rewritten has no English and no second register.
          const line = card.prompt.turns && (answer.examples.find((e) => e.spoken === text || e.standard === text) ?? { standard: text, spoken: null, regional: null, gloss: null })
          return line ? (
            <li key={text}>
              <Line line={line} register={register} name={`answer ${i + 1}`} first={i === 0} />
            </li>
          ) : (
            <li key={text} lang={answer.lang} className="type-reading">
              {text}
            </li>
          )
        })}
      </ul>
      {answer.form && <FormLine text={answer.form} lang={card.track} />}
    </>
  )
}

/** What was typed or picked above what was expected, on one left edge. */
function Comparison({ card, typed }: { card: StudyCard; typed: Typed }) {
  const { answer } = card
  const match = typed.check?.verdict === 'match'
  const other = match && typed.check?.matched !== answer.display
  const found = typed.check?.comparison
  const remark = !typed.check
    ? 'The answer could not be checked. Compare the two yourself.'
    : other
      ? 'Your form is also accepted.'
      : (typed.check.reason ?? (found?.kind === 'register' ? differs(card, found.label) : null))
  return (
    <>
      <dl className="flex flex-col gap-4 sm:grid sm:grid-cols-answer sm:items-baseline sm:gap-x-6 sm:gap-y-3">
        <div className="sm:contents">
          <dt className="type-data text-ink-subtle">{typed.how === 'chosen' ? 'You chose' : 'You wrote'}</dt>
          <dd lang={answer.lang} className="type-reading">
            {typed.text}
          </dd>
          {/* What there is to say about this form stays with it. */}
          {remark && (
            <dd className="max-w-measure type-body sm:col-start-2">
              <Forms text={remark} lang={card.track} />
            </dd>
          )}
        </div>
        <div className="sm:contents">
          <dt className="type-data text-ink-subtle sm:mt-3">{match && !other ? 'Matches' : other ? 'Model answer' : 'Expected'}</dt>
          <dd id="answer-text" lang={answer.lang} className={`sm:mt-3 ${card.mode === 'register' ? 'type-reading' : 'type-headword'}`}>
            {answer.display}
          </dd>
        </div>
      </dl>
      {answer.form && <FormLine text={answer.form} lang={card.track} />}
    </>
  )
}

/** The morphological line: Finnish words are marked as Finnish, and mono type needs no italics. */
function FormLine({ text, lang }: { text: string; lang: StudyCard['track'] }) {
  return (
    <p className="mt-2 type-data text-ink-muted">
      <Forms text={text} lang={lang} italic={false} />
    </p>
  )
}

export function Note({ note, lang }: { note: RuleNote; lang: StudyCard['track'] }) {
  return (
    <div className="mt-6">
      <p className="max-w-measure type-body">
        <Forms text={note.text} lang={lang} />
      </p>
      {note.contrast && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {([
            [note.contrast.a, note.contrast.aGloss],
            [note.contrast.b, note.contrast.bGloss],
          ] as const).map(([text, gloss], i) => (
            <p key={i} className="border-t border-border-strong pt-2">
              <span lang={lang} className="block type-reading">
                {text}
              </span>
              {gloss && (
                <span className="block type-body text-ink-muted">
                  {note.contrast?.remark ? <Forms text={gloss} lang={lang} /> : <Gloss text={gloss} lang={lang} />}
                </span>
              )}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

function Pair({ example, lang, register }: { example: Example; lang: StudyCard['track']; register: Register }) {
  return (
    <div className="border-t border-border pt-4">
      <Registers example={example} lang={lang} active={register} />
      {example.gloss && (
        <p className="mt-2 type-body text-ink-muted">
          <Gloss text={example.gloss} lang={lang} />
        </p>
      )}
    </div>
  )
}
