import type { Ref } from 'react'
import type { Register } from '~/lib/shared/card'
import type { StudyCard } from '~/lib/shared/study'
import { Said } from '../audio/Play'
import { Dialogue } from '../ui/Dialogue'
import { Picture } from '../ui/Picture'
import { Pronunciation } from '../ui/Pronunciation'
import { Blanks } from './Blanks'
import { Gloss } from './Forms'
import { promptType } from './format'
import type { Sounds } from './say'

const MODE_NAMES: Record<StudyCard['mode'], string> = {
  flip: 'recall',
  typed: 'typed',
  register: 'register',
  listen: 'listening',
  decide: 'decision',
  upgrade: 'rewrite',
}

/** `chapter` is null in a drill until the answer is revealed. */
export function Prompt({ card, chapter, drill, register, sounds, ref }: { card: StudyCard; chapter: string | null; drill: boolean; register: Register; sounds: Sounds; ref: Ref<HTMLDivElement> }) {
  return (
    <>
      <p className="type-data text-ink-subtle">{[drill ? 'Contrast drill' : null, chapter, card.prompt.turns ? 'conversation' : MODE_NAMES[card.mode]].filter(Boolean).join(' · ')}</p>
      <div ref={ref} id="card-prompt" tabIndex={-1} data-quiet-focus className="mt-8">
        <PromptText card={card} register={register} sounds={sounds} />
      </div>
    </>
  )
}

/** The question itself. Also shown above the field that asks for it again. */
export function PromptText({ card, register = 'standard', sounds }: { card: StudyCard; register?: Register; sounds?: Sounds }) {
  const { prompt } = card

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
      <div className="mt-3">
        <Said sound={sounds?.prompt ?? null} name="the prompt" first={sounds?.first === 'prompt'}>
          <p lang={prompt.lang} className={promptType(prompt.text)}>
            <Blanks text={prompt.text} lang={card.track} />
          </p>
        </Said>
      </div>
      <Pronunciation guide={card.promptPronunciation} lang={prompt.lang} className="mt-2" />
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
