import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { GapExercise } from '~/lib/shared/practice'
import { fail, ok, type Result } from '~/lib/shared/result'
import type { AnswerCheck } from '~/lib/shared/study'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Blanks } from '../review/Blanks'
import { Forms, Gloss } from '../review/Forms'
import { studyApi } from '../study-client'
import { Button } from '../ui/Button'
import { Kbd } from '../ui/Kbd'
import { gapRemark } from './practice-words'
import { Solution } from './Solution'

async function checkGap(chapterId: string, slug: string, text: string): Promise<Result<AnswerCheck>> {
  const result = await call(() => libraryApi.checkExercise({ data: { chapterId, slug, given: { text } } }))
  if (!result.ok) return result
  return result.data.kind === 'gap' ? ok(result.data.check) : fail('invalid', 'That exercise has changed. Load the page again.')
}

/** One gap to fill, checked at once (R7.3.3). `cardId`: the sentence is a card's, asked without a review. */
export function Gap({ chapterId, exercise, cardId = null, next = null, focus = false }: { chapterId: string; exercise: GapExercise; cardId?: string | null; next?: { label: string; go: () => void } | null; focus?: boolean }) {
  const { prompt, answer } = exercise
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [check, setCheck] = useState<AnswerCheck | null>(null)
  const [said, setSaid] = useState('')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (focus) field.current?.focus()
  }, [focus])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || text.trim() === '') return
    setBusy(true)
    const result = await (cardId === null ? checkGap(chapterId, exercise.slug, text) : call(() => studyApi.checkAnswer({ data: { cardId, text } })))
    setBusy(false)
    if (!result.ok) return setSaid(result.error.message)
    setSaid('')
    setCheck(result.data)
    if (result.data.verdict === 'match') setOpen(true)
    else field.current?.focus()
  }

  const right = check?.verdict === 'match'
  // A form the analyser accepts, but the author did not list, is written as it was typed.
  const form = (right && (check.matched ?? text.trim())) || answer.display
  const filled = (word: string) => {
    const sentence = prompt.text.replace('___', word)
    return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}`
  }

  return (
    <>
      <p id={`${id}-text`} lang="fi" className="type-reading">
        <Blanks text={prompt.text} lang="fi" />
      </p>
      {prompt.gloss && (
        <p className="type-body text-ink-muted">
          <Gloss text={prompt.gloss} lang="fi" />
        </p>
      )}
      {open ? (
        <Solution sentence={filled(form)} written={right || text.trim() === '' ? null : filled(text.trim())} verdict={right ? 'That is right.' : null} rule={answer.note?.text ?? ''} also={answer.accept.filter((a) => a !== form).map(filled)} next={next} />
      ) : (
        <form onSubmit={(e) => void submit(e)} className="mt-3">
          <label htmlFor={id} className="mb-1 block type-ui">
            {prompt.cue ? (
              <>
                The form of{' '}
                <span lang="fi" className="font-semibold">
                  {prompt.cue}
                </span>
              </>
            ) : (
              prompt.instruction
            )}
          </label>
          <input
            ref={field}
            id={id}
            aria-describedby={`${id}-text`}
            aria-invalid={check?.verdict === 'mismatch' || undefined}
            lang="fi"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setCheck(null)
              setSaid('')
            }}
            readOnly={busy}
            maxLength={600}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="min-h-target w-full rounded-sm border border-control bg-elevated px-3 py-2 type-reading"
          />
          <div className="mt-3 flex flex-wrap items-center gap-6">
            <Button type="submit" variant="secondary" aria-disabled={busy || text.trim() === ''}>
              Check <Kbd>Enter</Kbd>
            </Button>
            <Button onClick={() => setOpen(true)}>Show answer</Button>
          </div>
        </form>
      )}
      <div role="status" className="mt-3 max-w-measure">
        {(said || (!open && check)) && (
          <p className="type-body">
            <Forms text={said || (check ? gapRemark(check, text) : '')} lang="fi" />
          </p>
        )}
      </div>
    </>
  )
}
