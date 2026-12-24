import { Volume2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { StudyCard } from '~/lib/shared/study'
import type { Rate } from '~/lib/shared/audio'
import { usePlay } from '../audio/Play'
import { Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'

type State = 'quiet' | 'blocked' | 'unreachable' | { stuck: string }

/**
 * The sound that is the question. It plays by itself once if the browser allows. Nothing here names what
 * is said. When nothing can play it, the card gives its place to another (`onUnplayable`).
 */
export function Listen({ card, busy, onUnplayable }: { card: StudyCard; busy: boolean; onUnplayable: (cardId: string) => Promise<string | null> }) {
  const play = usePlay()
  const [state, setState] = useState<State>('quiet')
  const [unplayable, setUnplayable] = useState(false)
  const asked = useRef(false)

  const target = card.prompt.audio ?? card.answer.display
  const say = useCallback(
    async (rate: Rate) => {
      const outcome = await play(target, card.track, rate, { exact: true, region: card.region ?? undefined })
      if (outcome === 'none') setUnplayable(true)
      else if (outcome === 'blocked' || outcome === 'unreachable') setState(outcome)
      else if (outcome === 'playing') setState('quiet')
    },
    [play, target, card.track, card.region],
  )

  useEffect(() => {
    if (asked.current) return
    asked.current = true
    void say('normal')
  }, [say])

  const setAside = useCallback(async () => {
    const failed = await onUnplayable(card.id)
    if (failed) setState({ stuck: failed })
  }, [onUnplayable, card.id])

  // Not while a grade is being saved: the session has to hold still to give up a card.
  const swapped = useRef(false)
  useEffect(() => {
    if (!unplayable || busy || swapped.current) return
    swapped.current = true
    void setAside()
  }, [unplayable, busy, setAside])

  return (
    <div data-say-scope className="mt-6">
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="secondary" data-say="normal" aria-keyshortcuts="A" onClick={() => void say('normal')}>
          <Volume2 size={18} strokeWidth={1.5} aria-hidden="true" />
          <span>
            Play<span className="sr-only"> the recording</span>
          </span>
          <Kbd single>A</Kbd>
        </Button>
        <Button data-say="slow" aria-keyshortcuts="Shift+A" onClick={() => void say('slow')}>
          <span>
            Slow<span className="sr-only">, play the recording</span>
          </span>
          <Kbd single>Shift A</Kbd>
        </Button>
      </div>
      <p aria-live="polite" className="mt-2 type-body text-ink-muted">
        {state === 'blocked' && 'Nothing has played yet. Press Play to hear it.'}
        {state === 'unreachable' && "Couldn't reach Vire for the recording. Check that it is running, then press Play."}
        {typeof state === 'object' && `Nothing here can play this. ${state.stuck}`}
      </p>
      {typeof state === 'object' && (
        <Button variant="secondary" onClick={() => void setAside()}>
          Try setting it aside again
        </Button>
      )}
    </div>
  )
}
