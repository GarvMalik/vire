/**
 * Calm Learn-Before-Test introduction sheet (R8.2b.3).
 * Shown before unseen items enter their retrieval micro-wave. Zero answer input, zero 1-4 grade
 * buttons, 0 ms transitions, >= 44x44px mobile touch targets, zero all-caps, zero em dashes.
 */
import type { Ref } from 'react'
import type { Register } from '~/lib/shared/card'
import type { TeachCard as TeachCardData } from '~/lib/shared/study'
import { Heard, PlayButtons, Said } from '../audio/Play'
import { Registers } from '../Registers'
import { Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { Picture } from '../ui/Picture'
import { Pronunciation } from '../ui/Pronunciation'
import { Forms, Gloss } from './Forms'

export function TeachActions({
  busy,
  onContinue,
  onKnow,
  onBury,
}: {
  busy: boolean
  onContinue: () => void
  onKnow: () => void
  onBury: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <Button variant="primary" aria-disabled={busy} aria-keyshortcuts="Space Enter" onClick={onContinue}>
        Got it, test me next <Kbd onAccent>Space</Kbd>
      </Button>
      <Button variant="secondary" aria-disabled={busy} aria-keyshortcuts="K" onClick={onKnow}>
        I already know this <Kbd single>K</Kbd>
      </Button>
      <Button aria-disabled={busy} aria-keyshortcuts="B" onClick={onBury}>
        Bury until tomorrow <Kbd single>B</Kbd>
      </Button>
    </div>
  )
}

export function TeachCard({
  teach,
  register,
  onSwitchRegister,
  headingRef,
}: {
  teach: TeachCardData
  register: Register
  onSwitchRegister: () => void
  headingRef: Ref<HTMLDivElement>
}) {
  const hasSpokenDiff = teach.track === 'fi' && Boolean(teach.spoken) && teach.spoken !== teach.lemma
  const activeHeadword = register === 'spoken' && hasSpokenDiff && teach.spoken ? teach.spoken : teach.lemma
  const activePron = register === 'spoken' && hasSpokenDiff ? (teach.pronunciation.spoken ?? teach.pronunciation.standard) : teach.pronunciation.standard
  const contextParts = [
    'New item',
    teach.collection,
    `${teach.waveIndex} of ${teach.waveTotal} to learn`,
  ].filter(Boolean)

  return (
    <div className="flex flex-1 flex-col">
      <div className="flex-1 pb-8">
        <p className="type-data text-ink-subtle">{contextParts.join(' · ')}</p>

        <div ref={headingRef} id="teach-card" tabIndex={-1} data-quiet-focus className="mt-8 flex items-start gap-4 sm:gap-6">
          <div className="min-w-0 flex-1">
            <Said sound={{ text: activeHeadword, lang: teach.track }} name={register === 'spoken' ? 'the spoken form' : 'the item'} first>
              <h2 lang={teach.track} className="type-headword text-ink">
                {activeHeadword}
              </h2>
            </Said>
            <Pronunciation guide={activePron} lang={teach.track} className="mt-2" />
            {teach.gloss && <p className="mt-3 type-reading text-ink">{teach.gloss}</p>}
          </div>
          {teach.picture && <Picture name={teach.picture} />}
        </div>

        <Heard />

        {hasSpokenDiff && teach.spoken && (
          <div className="mt-6 border-t border-border pt-4">
            <Registers
              example={{ standard: teach.lemma, spoken: teach.spoken, regional: null, gloss: null }}
              lang={teach.track}
              active={register}
            />
            <div className="mt-2 flex justify-end">
              <Button onClick={onSwitchRegister} aria-keyshortcuts="R">
                {register === 'standard' ? 'Spoken' : 'Standard'} <Kbd single>R</Kbd>
              </Button>
            </div>
          </div>
        )}

        {teach.nuance && (
          <p className="mt-6 max-w-measure type-body text-ink-muted">
            <Forms text={teach.nuance} lang={teach.track} />
          </p>
        )}

        {teach.examples.length > 0 && (
          <div className="mt-6 flex flex-col gap-5 border-t border-border pt-5">
            {teach.examples.map((example) => {
              // A spoken line that is the same as the standard one is not shown twice.
              const spoken = example.spoken !== example.standard ? example.spoken : null
              return (
                <div key={example.standard}>
                  <Registers example={{ ...example, spoken }} lang={teach.track} active={register} tools={(text, _register, name) => <PlayButtons text={text} lang={teach.track} name={name} />} />
                  {example.gloss && (
                    <p className="mt-1 type-body text-ink-muted">
                      <Gloss text={example.gloss} lang={teach.track} />
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

    </div>
  )
}
