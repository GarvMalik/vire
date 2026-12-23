import { useCallback, useEffect, useRef, useState } from 'react'
import type { Rate } from '~/lib/shared/audio'
import type { Track } from '~/lib/shared/card'
import { audioApi } from '../audio-client'
import { call } from '../call'

const LANG: Record<Track, string> = { fi: 'fi-FI', en: 'en-GB' }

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

  const play = useCallback(
    async (text: string, lang: Track, rate: Rate) => {
      stop()
      const mine = turn.current
      const browser = () => {
        if (!('speechSynthesis' in window)) return setNote('No voice on this computer can say this.')
        const speech = new SpeechSynthesisUtterance(text)
        speech.lang = LANG[lang]
        speech.rate = rate === 'slow' ? 0.8 : 1
        const voices = window.speechSynthesis.getVoices()
        const none = voices.length > 0 && !voices.some((v) => v.lang.toLowerCase().startsWith(lang))
        window.speechSynthesis.speak(speech)
        setNote(none ? `The browser has no ${lang === 'fi' ? 'Finnish' : 'English'} voice, so this may sound wrong.` : 'Using the browser’s voice.')
      }
      const result = await call(() => audioApi.speak({ data: { text, lang, rate } }))
      if (mine !== turn.current) return
      if (!result.ok || result.data.kind === 'browser') return browser()
      const sound = new Audio(result.data.url)
      sound.preservesPitch = true
      sound.playbackRate = result.data.slowBy
      audio.current = sound
      sound.play().catch(() => {
        if (mine === turn.current) browser()
      })
    },
    [stop],
  )

  return { play, stop, note }
}
