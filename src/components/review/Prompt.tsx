import type { Ref } from 'react'
import type { Register } from '~/lib/shared/card'
import type { StudyCard } from '~/lib/shared/study'
import { Dialogue } from '../ui/Dialogue'
import { Picture } from '../ui/Picture'
import { Forms, Gloss } from './Forms'
import { promptType } from './format'

const MODE_NAMES: Record<StudyCard['mode'], string> = {
  flip: 'recall',
  typed: 'typed',
  register: 'register',
  listen: 'listening',
  decide: 'decision',
  upgrade: 'rewrite',
}

/** `chapter` is null in a drill until the answer is revealed. */
export function Prompt({ card, chapter, drill, register, ref }: { card: StudyCard; chapter: string | null; drill: boolean; register: Register; ref: Ref<HTMLDivElement> }) {
  return (
    <>
      <p className="type-data text-ink-subtle">{[drill ? 'Contrast drill' : null, chapter, card.prompt.turns ? 'conversation' : MODE_NAMES[card.mode]].filter(Boolean).join(' · ')}</p>
      <div ref={ref} id="card-prompt" tabIndex={-1} data-quiet-focus className="mt-8">
        <PromptText card={card} register={register} />
      </div>
    </>
  )
}

/** The question itself. Also shown above the field that asks for it again. */
export function PromptText({ card, register = 'standard' }: { card: StudyCard; register?: Register }) {
  const { prompt } = card
  const parts = prompt.text.split('___')

  return (
    <>
      <p className="type-body text-ink-muted">{prompt.instruction}</p>
      {prompt.turns && prompt.turns.length > 0 && (
        <div className="mt-4 mb-6">
          <Dialogue turns={prompt.turns} register={register} label="The conversation so far" />
        </div>
      )}
      {prompt.picture && (
        <div className="mt-4">
          <Picture name={prompt.picture.name} alt={prompt.picture.alt} />
        </div>
      )}
      <p lang={prompt.lang} className={`mt-3 ${promptType(prompt.text)}`}>
        {parts.map((part, i) => (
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
            <Forms text={part} lang={card.track} />
          </span>
        ))}
      </p>
      {(prompt.cue || prompt.gloss) && (
        <p className="mt-3 flex flex-wrap gap-x-4 type-body text-ink-muted">
          {prompt.cue && (
            <span className="type-reading text-ink" lang={prompt.lang}>
              {prompt.cue}
            </span>
          )}
          {prompt.gloss && (
            <span className="self-center">
              <Gloss text={prompt.gloss} lang={card.track} />
            </span>
          )}
        </p>
      )}
    </>
  )
}
