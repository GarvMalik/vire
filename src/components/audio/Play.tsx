import { Volume2 } from 'lucide-react'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import type { Rate } from '~/lib/shared/audio'
import type { Track } from '~/lib/shared/card'
import type { Region } from '~/lib/shared/content'
import { useShortcuts } from '../keys/KeyboardProvider'
import { Button } from '../ui/Button'
import { usePlayer } from './player'

const Context = createContext<ReturnType<typeof usePlayer>>({ play: () => Promise.resolve('none' as const), stop: () => {}, note: '' })

/**
 * The voice of a reading page. `A` and `Shift+A` play the passage that has focus, and otherwise the
 * one marked `first`, or the first one on the page. A passage is whatever carries `data-say-scope`.
 */
export function PlayerProvider({ children, placed = false }: { children: ReactNode; placed?: boolean }) {
  const player = usePlayer()

  useShortcuts((command) => {
    if (command.type !== 'play') return false
    const scope = document.activeElement?.closest('[data-say-scope]') ?? document.querySelector('[data-say-scope=first]') ?? document.querySelector('[data-say-scope]')
    const button = scope?.querySelector<HTMLButtonElement>(`[data-say="${command.slow ? 'slow' : 'normal'}"]`)
    button?.click()
    return Boolean(button)
  })

  return (
    <Context.Provider value={player}>
      {children}
      {!placed && <Heard className="sticky bottom-16 z-10 bg-canvas px-5 lg:bottom-0" />}
    </Context.Provider>
  )
}

/** Whose voice is heard, when that needs saying. Always in the page, so that it is announced; empty, it takes no room. */
export function Heard({ className = '' }: { className?: string }) {
  const { note } = useContext(Context)
  return (
    // Not role="status": the review sheet has one of those, its notice line.
    <p aria-live="polite" className={`type-data text-ink-muted ${note ? 'py-2' : ''} ${className}`}>
      {note}
    </p>
  )
}

/** For a view that has to know whether anything was heard. */
export const usePlay = () => useContext(Context).play

/** Silences whatever is playing when `when` changes, such as to another card. */
export function Hush({ when }: { when: unknown }) {
  const { stop } = useContext(Context)
  useEffect(() => stop, [when, stop])
  return null
}

/** Where the item on show belongs. The buttons inside read it in that accent (R7.1.7). */
export const Accent = createContext<Region | undefined>(undefined)

/** A text with its two sound buttons beside it, or under it where the line is full. */
export function Said({ sound, name, first, children }: { sound: { text: string; lang: Track } | null; name: string; /** `A` plays this one before the others on the page. */ first: boolean; children: ReactNode }) {
  if (!sound) return children
  return (
    <div data-say-scope={first ? 'first' : ''} className="flex flex-wrap items-center gap-x-6">
      <div className="min-w-0">{children}</div>
      <PlayButtons text={sound.text} lang={sound.lang} name={name} />
    </div>
  )
}

/** Play and slow play, side by side. `name` says which passage, for a screen reader. */
export function PlayButtons({ text, lang, name }: { text: string; lang: Track; name: string }) {
  const { play } = useContext(Context)
  const region = useContext(Accent)
  const say = (rate: Rate) => void play(text, lang, rate, { region })
  return (
    <span className="-ml-3 flex gap-1">
      <Button data-say="normal" aria-label={`Play ${name}`} aria-keyshortcuts="A" onClick={() => say('normal')}>
        <Volume2 size={18} strokeWidth={1.5} aria-hidden="true" />
      </Button>
      <Button data-say="slow" aria-keyshortcuts="Shift+A" onClick={() => say('slow')}>
        Slow<span className="sr-only">, play {name}</span>
      </Button>
    </span>
  )
}
