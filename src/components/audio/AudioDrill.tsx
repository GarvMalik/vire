/**
 * Hands-Free Audio-Only Drill (R8.4.5).
 * Runs a non-FSRS sequential audio loop (prompt audio -> configurable 3s/5s/8s pause -> answer audio -> advance)
 * backed by cached/local server audio + HTML5 <audio> + Web Media Session API controls,
 * logging listens strictly to `practice_logs` without mutating FSRS card states.
 */
import { Link } from '@tanstack/react-router'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Track } from '~/lib/shared/card'
import type { Region } from '~/lib/shared/content'
import type { AudioDrillItem, AudioDrillView } from '~/lib/shared/study'
import { audioApi } from '../audio-client'
import { call, REMOTE_TIMEOUT_MS } from '../call'
import { Page } from '../shell/Page'
import type { Above } from '../shell/Back'
import { studyApi } from '../study-client'
import { BUTTON, Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad, useTitle } from '../useLoad'

const PAUSE_OPTIONS = [3, 5, 8] as const
type PauseSeconds = (typeof PAUSE_OPTIONS)[number]
type StepPhase = 'idle' | 'prompt' | 'pause' | 'answer' | 'done'

function makeAttemptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return '00000000-0000-4000-8000-000000000000'
}

export function AudioDrillScreen({ collectionId }: { collectionId?: string | undefined }) {
  const { state, retry } = useLoad(
    `audio-drill ${collectionId ?? ''}`,
    () =>
      collectionId
        ? studyApi.getAudioDrill({ data: { collectionId } })
        : Promise.resolve({ ok: false as const, error: { code: 'not_found' as const, message: 'Choose a chapter or pack first.' } }),
  )
  useTitle(state.status === 'ready' ? `Audio drill · ${state.data.title}` : 'Audio drill')
  const backTo: Above = state.status === 'ready' ? (state.data.kind === 'chapter' ? '/finnish' : state.data.track === 'fi' ? '/words' : '/decks') : '/finnish'

  return (
    <Page title={state.status === 'ready' ? state.data.title : 'Audio drill'} under={backTo}>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && <DrillPlayer drill={state.data} />}
    </Page>
  )
}

function DrillPlayer({ drill }: { drill: AudioDrillView }) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [pauseSec, setPauseSec] = useState<PauseSeconds>(5)
  const [phase, setPhase] = useState<StepPhase>('idle')
  const [listened, setListened] = useState(0)
  const [statusNote, setStatusNote] = useState('')

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const runIdRef = useRef(0)
  const itemStartedAtRef = useRef<number>(0)

  const item: AudioDrillItem | undefined = drill.items[index]

  const stopPlayback = useCallback(() => {
    runIdRef.current++
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.removeAttribute('src')
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore unavailable speech synthesis engines.
      }
    }
  }, [])

  const speakOnce = useCallback(
    async (text: string, lang: Track, region: Region | null, myRun: number): Promise<void> => {
      const res = await call(
        () => audioApi.speak({ data: { text, lang, rate: 'normal', ...(region ? { region } : {}) } }),
        { timeoutMs: REMOTE_TIMEOUT_MS },
      )
      if (runIdRef.current !== myRun) return

      if (res.ok && res.data.kind === 'file') {
        const file = res.data
        setStatusNote('')
        await new Promise<void>((resolve) => {
          const el = audioRef.current ?? new Audio()
          audioRef.current = el
          const done = () => {
            el.onended = null
            el.onerror = null
            resolve()
          }
          el.onended = done
          el.onerror = done
          el.src = file.url
          el.playbackRate = file.slowBy
          void el.play().catch(done)
        })
        return
      }

      // Offline / zero-key fallback: browser speechSynthesis, or silent visual step if headless/unavailable.
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        setStatusNote('Using browser voice (offline fallback).')
        await new Promise<void>((resolve) => {
          try {
            const utter = new SpeechSynthesisUtterance(text)
            utter.lang = lang === 'fi' ? 'fi-FI' : region === 'american' ? 'en-US' : 'en-GB'
            const fallbackTimer = setTimeout(resolve, 2500)
            utter.onend = () => {
              clearTimeout(fallbackTimer)
              resolve()
            }
            utter.onerror = () => {
              clearTimeout(fallbackTimer)
              resolve()
            }
            window.speechSynthesis.speak(utter)
          } catch {
            resolve()
          }
        })
        return
      }

      setStatusNote('Audio voice unavailable offline; stepping silently on screen.')
      await new Promise<void>((resolve) => {
        timerRef.current = setTimeout(resolve, 1200)
      })
    },
    [],
  )

  const runCurrent = useCallback(
    async (atIndex: number, pauseSeconds: PauseSeconds) => {
      const currentItem = drill.items[atIndex]
      if (!currentItem) {
        setPlaying(false)
        setPhase('done')
        return
      }
      stopPlayback()
      const myRun = runIdRef.current
      itemStartedAtRef.current = Date.now()
      setPhase('prompt')
      await speakOnce(currentItem.promptText, currentItem.promptLang, currentItem.region, myRun)
      if (runIdRef.current !== myRun) return

      setPhase('pause')
      await new Promise<void>((resolve) => {
        timerRef.current = setTimeout(resolve, pauseSeconds * 1000)
      })
      if (runIdRef.current !== myRun) return

      setPhase('answer')
      await speakOnce(currentItem.answerText, currentItem.answerLang, currentItem.region, myRun)
      if (runIdRef.current !== myRun) return

      const durationMs = Math.min(3_600_000, Math.max(0, Date.now() - itemStartedAtRef.current))
      void call(() =>
        studyApi.logAudioDrill({
          data: {
            attemptId: makeAttemptId(),
            cardId: currentItem.cardId,
            collectionId: drill.collectionId,
            durationMs,
          },
        }),
      )
      setListened((n) => n + 1)

      if (atIndex + 1 < drill.items.length) {
        setIndex(atIndex + 1)
      } else {
        setPlaying(false)
        setPhase('done')
      }
    },
    [drill.collectionId, drill.items, speakOnce, stopPlayback],
  )

  useEffect(() => {
    if (!playing) {
      stopPlayback()
      return
    }
    const startTimer = setTimeout(() => {
      void runCurrent(index, pauseSec)
    }, 0)
    return () => {
      clearTimeout(startTimer)
      stopPlayback()
    }
  }, [playing, index, pauseSec, runCurrent, stopPlayback])

  // Web Media Session API controls (R8.4.5)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    if (typeof MediaMetadata !== 'undefined' && item) {
      ms.metadata = new MediaMetadata({
        title: item.lemma,
        artist: 'Vire',
        album: drill.title,
      })
    }
    ms.playbackState = playing ? 'playing' : 'paused'
    const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler)
      } catch {
        // Unsupported action on this browser.
      }
    }
    safeSet('play', () => setPlaying(true))
    safeSet('pause', () => setPlaying(false))
    safeSet('nexttrack', () => setIndex((i) => Math.min(drill.items.length - 1, i + 1)))
    safeSet('previoustrack', () => setIndex((i) => Math.max(0, i - 1)))
    return () => {
      safeSet('play', null)
      safeSet('pause', null)
      safeSet('nexttrack', null)
      safeSet('previoustrack', null)
    }
  }, [drill.items.length, drill.title, item, playing])

  // Handle background tab pause/resume calmly (iOS Safari background timer safeguard).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && playing) {
        setStatusNote('Playback may pause when the screen locks on iOS Safari; press Play to resume.')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [playing])

  // Keyboard controls: Space play/pause, ArrowLeft previous, ArrowRight next.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName)) return
      if (event.key === ' ') {
        event.preventDefault()
        setPlaying((p) => !p)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        setIndex((i) => Math.min(drill.items.length - 1, i + 1))
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setIndex((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drill.items.length])

  if (drill.items.length === 0) {
    return (
      <div className="max-w-measure">
        <p className="type-reading">This collection has no active cards for an audio drill.</p>
      </div>
    )
  }

  return (
    <div className="max-w-measure">
      <p className="border-l-2 border-ochre pl-3 type-data text-ink">
        Hands-free audio drill · Schedule unchanged
      </p>
      <p className="mt-2 type-data text-ink-muted">
        Item {Math.min(index + 1, drill.items.length)} of {drill.items.length}
        {listened > 0 ? ` · ${listened} listened` : ''}
      </p>

      {phase === 'done' ? (
        <section className="mt-8 border-t border-border-strong pt-6">
          <h2 className="type-heading">Audio drill complete</h2>
          <p className="mt-2 type-body text-ink-muted">
            You listened through {drill.items.length} items. Your FSRS schedule was not changed.
          </p>
          <div className="mt-6 flex flex-wrap gap-4">
            <Button
              variant="primary"
              onClick={() => {
                setIndex(0)
                setPhase('idle')
                setPlaying(true)
              }}
            >
              Play again
            </Button>
            {drill.kind === 'chapter' ? (
              <Link to="/finnish/$id" params={{ id: drill.collectionId }} className={BUTTON.secondary}>
                Back to chapter
              </Link>
            ) : (
              <Link to={drill.track === 'fi' ? '/words' : '/decks'} search={{ pack: drill.collectionId }} className={BUTTON.secondary}>
                Back to pack
              </Link>
            )}
          </div>
        </section>
      ) : (
        item && (
          <section aria-live="polite" className="mt-6 border-y border-border-strong py-6">
            <p className="type-data text-ink-muted">
              {phase === 'prompt'
                ? 'Listening to prompt'
                : phase === 'pause'
                  ? `Think of the answer (${pauseSec}s pause)`
                  : phase === 'answer'
                    ? 'Listening to answer'
                    : 'Ready to play'}
            </p>
            <p lang={item.promptLang} className="mt-3 type-headword">
              {item.promptText}
            </p>
            {(phase === 'answer' || phase === 'idle') && (
              <p lang={item.answerLang} className="mt-4 border-t border-border pt-4 type-reading text-ink-muted">
                {phase === 'answer' ? item.answerText : 'Answer speaks after the pause.'}
              </p>
            )}
          </section>
        )
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          aria-label="Previous item"
          aria-disabled={index === 0}
          onClick={() => {
            if (index > 0) setIndex((i) => i - 1)
          }}
        >
          <SkipBack size={18} strokeWidth={1.5} aria-hidden="true" />
          Previous
        </Button>
        <Button
          variant="primary"
          onClick={() => {
            if (phase === 'done') {
              setIndex(0)
              setPhase('idle')
            }
            setPlaying((p) => !p)
          }}
        >
          {playing ? <Pause size={18} strokeWidth={1.5} aria-hidden="true" /> : <Play size={18} strokeWidth={1.5} aria-hidden="true" />}
          {playing ? 'Pause' : 'Play'}
        </Button>
        <Button
          variant="secondary"
          aria-label="Next item"
          aria-disabled={index >= drill.items.length - 1}
          onClick={() => {
            if (index < drill.items.length - 1) setIndex((i) => i + 1)
          }}
        >
          Next
          <SkipForward size={18} strokeWidth={1.5} aria-hidden="true" />
        </Button>
      </div>

      <div role="group" aria-label="Pause between prompt and answer" className="mt-6 flex flex-wrap items-center gap-2">
        <span className="type-data text-ink-muted">Pause:</span>
        {PAUSE_OPTIONS.map((sec) => (
          <Button
            key={sec}
            variant={pauseSec === sec ? 'secondary' : 'quiet'}
            aria-pressed={pauseSec === sec}
            onClick={() => setPauseSec(sec)}
          >
            {sec}s
          </Button>
        ))}
      </div>

      <p role="status" className="mt-4 type-data text-ink-muted">
        {statusNote || 'Space plays or pauses. Left and Right move between items. Keep the screen awake on iOS Safari if background timers pause.'}
      </p>
    </div>
  )
}
