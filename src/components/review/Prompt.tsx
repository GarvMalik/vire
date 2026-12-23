import type { Ref } from 'react'
import type { StudyCard } from '~/lib/shared/study'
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

export function Prompt({ card, ref }: { card: StudyCard; ref: Ref<HTMLDivElement> }) {
  const { prompt } = card
  const parts = prompt.text.split('___')

  return (
    <>
      <p className="type-data text-ink-subtle">{[card.collection, MODE_NAMES[card.mode]].filter(Boolean).join(' · ')}</p>
      <div ref={ref} id="card-prompt" tabIndex={-1} data-quiet-focus className="mt-8">
        <p className="type-body text-ink-muted">{prompt.instruction}</p>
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
            {prompt.gloss && <span className="self-center">
                <Gloss text={prompt.gloss} lang={card.track} />
              </span>}
          </p>
        )}
      </div>
    </>
  )
}
