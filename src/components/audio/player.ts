import { useCallback, useEffect, useRef, useState } from 'react'
import { localeOf, type Rate } from '~/lib/shared/audio'
import type { Track } from '~/lib/shared/card'
import type { Region } from '~/lib/shared/content'
import { audioApi } from '../audio-client'
import { call } from '../call'

/**
 * What became of a request to play. `blocked`: the browser wants a key press or a click first.
 * `none`: nothing here can say it. `unreachable`: Vire did not answer and the browser has no voice either.
 * `replaced`: another request, or `stop`, came first.
 */
export type Played = 'playing' | 'blocked' | 'none' | 'unreachable' | 'replaced'

/** Voices load late in some browsers. Gives them a moment. */
function voices(): Promise<SpeechSynthesisVoice[]> {
  const now = window.speechSynthesis.getVoices()
  if (now.length > 0) return Promise.resolve(now)
  return new Promise((resolve) => {
    const done = () => resolve(window.speechSynthesis.getVoices())
    window.speechSynthesis.addEventListener('voiceschanged', done, { once: true })
    setTimeout(done, 1000)
  })
}

/** One voice at a time: a new request, `stop` and leaving the page all silence the one before. */
export function usePlayer() {
  /** What the learner should know about what is heard, such as whose voice it is. */
  const [note, setNote] = useState('')
  const turn = useRef(0)
  const audio = useRef<HTMLAudioElement | null>(null)

  const silence = useCallback(() => {
    turn.current++
    audio.current?.pause()
    audio.current = null
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }, [])

  const stop = useCallback(() => {
    silence()
    setNote('')
  }, [silence])

  useEffect(() => silence, [silence])

  /** `exact`: only a voice of the language will do, as when hearing it is the question. `region` decides the accent. */
  const play = useCallback(
    async (text: string, lang: Track, rate: Rate, { exact = false, region }: { exact?: boolean; region?: Region | undefined } = {}): Promise<Played> => {
      stop()
      const mine = turn.current
      const browser = async (): Promise<Played> => {
        const nothing = () => {
          setNote('No voice on this computer can say this.')
          return 'none' as const
        }
        if (!('speechSynthesis' in window)) return nothing()
        const found = exact ? await voices() : window.speechSynthesis.getVoices()
        if (mine !== turn.current) return 'replaced'
        const none = !found.some((v) => v.lang.toLowerCase().startsWith(lang))
        if (exact && none) return nothing()
        const speech = new SpeechSynthesisUtterance(text)
        speech.lang = localeOf(lang, region)
        speech.rate = rate === 'slow' ? 0.8 : 1
        const heard = new Promise<Played>((resolve) => {
          speech.onstart = () => resolve('playing')
          speech.onerror = (e) => resolve(e.error === 'not-allowed' ? 'blocked' : e.error === 'canceled' || e.error === 'interrupted' ? 'replaced' : 'none')
          // Some browsers report neither: take silence from them as a voice that started.
          setTimeout(() => resolve('playing'), 3000)
        })
        window.speechSynthesis.speak(speech)
        setNote(found.length > 0 && none ? `The browser has no ${lang === 'fi' ? 'Finnish' : 'English'} voice, so this may sound wrong.` : 'Using the browser’s voice.')
        return heard
      }
      const result = await call(() => audioApi.speak({ data: { text, lang, rate, ...(region ? { region } : {}) } }), { quiet: true })
      if (mine !== turn.current) return 'replaced'
      if (!result.ok) {
        const own = await browser()
        return own === 'none' ? 'unreachable' : own
      }
      if (result.data.kind === 'browser') return browser()
      const sound = new Audio(result.data.url)
      sound.preservesPitch = true
      sound.playbackRate = result.data.slowBy
      audio.current = sound
      try {
        await sound.play()
        return 'playing'
      } catch (error) {
        if (mine !== turn.current) return 'replaced'
        // Playing by itself can be refused. That is not a missing voice.
        if (error instanceof DOMException && error.name === 'NotAllowedError') return 'blocked'
        return browser()
      }
    },
    [stop],
  )

  return { play, stop, note }
}
