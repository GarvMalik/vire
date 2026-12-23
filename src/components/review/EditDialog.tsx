import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { StudyCard } from '~/lib/shared/study'
import { call } from '../call'
import { studyApi } from '../study-client'
import { BUTTON, Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { readEdit } from './edit'

const FIELD = 'w-full rounded-sm border border-control bg-elevated px-3 py-2 type-body'

type FieldProps = { name: string; label: string; value: string; lang: string; rows?: number; help?: string; first?: boolean }

function Field({ name, label, value, lang, rows, help, first }: FieldProps) {
  const id = useId()
  const described = help ? { 'aria-describedby': `${id}-help` } : {}
  return (
    <div>
      <label htmlFor={id} className="mb-1 block type-ui">
        {label}
      </label>
      {rows ? (
        <textarea id={id} name={name} defaultValue={value} lang={lang} rows={rows} className={FIELD} {...described} />
      ) : (
        <input data-first-focus={first ? '' : undefined} id={id} name={name} defaultValue={value} lang={lang} className={`${FIELD} min-h-target`} autoComplete="off" {...described} />
      )}
      {help && (
        <p id={`${id}-help`} className="mt-1 type-data text-ink-muted">
          {help}
        </p>
      )}
    </div>
  )
}

type Editable = Pick<StudyCard, 'id' | 'version' | 'mode' | 'prompt' | 'answer'>

export function EditDialog({ card, onSaved, onClose }: { card: Editable; onSaved: (card: StudyCard) => void; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const { prompt, answer } = card

  const form = useRef<HTMLFormElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const [asking, setAsking] = useState(false)
  /** Where the user was when the question came up. */
  const from = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (asking) keep.current?.focus()
  }, [asking])

  function keepEditing() {
    setAsking(false)
    from.current?.focus()
  }

  /** Esc, the close button and Cancel. Only real changes are worth a question. */
  function leave() {
    if (asking) return keepEditing()
    const fields = form.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea') ?? []
    if (![...fields].some((f) => f.value !== f.defaultValue)) return onClose()
    from.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setAsking(true)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    const next = readEdit(card, (name) => {
      const value = data.get(name)
      return typeof value === 'string' ? value : ''
    })
    if (!next.ok) return setError(next.message)
    setSaving(true)
    const result = await call(() => studyApi.editCard({ data: { cardId: card.id, version: card.version, prompt: next.prompt, answer: next.answer } }))
    setSaving(false)
    if (!result.ok) return setError(`${result.error.message} Your text is still here.`)
    onSaved(result.data)
    onClose()
  }

  return (
    <Dialog title="Edit card" onClose={leave}>
      <form ref={form} onSubmit={(e) => void save(e)} className="flex flex-col gap-4">
        <Field name="instruction" label="Instruction" value={prompt.instruction} lang="en" first />
        <Field name="text" label="Prompt" value={prompt.text} lang={prompt.lang} rows={2} help="In a typed card, three underscores mark the gap." />
        <Field name="cue" label="Cue" value={prompt.cue ?? ''} lang={prompt.lang} />
        <Field name="gloss" label="Gloss" value={prompt.gloss ?? ''} lang="en" />
        <Field name="display" label="Answer" value={answer.display} lang={answer.lang} />
        <Field name="accept" label="Accepted typed answers" value={answer.accept.join('\n')} lang={answer.lang} rows={3} help="One to a line. If you change the answer and not this list, only the new answer counts." />
        <Field name="form" label="Form" value={answer.form ?? ''} lang="en" />
        <Field name="note" label="Rule note" value={answer.note?.text ?? ''} lang="en" rows={5} help="Put asterisks around a cited word form to set it in italics: *-lla*." />
        <p role="alert" className="type-body text-terracotta">
          {error}
        </p>
        {asking && (
          <div role="group" aria-labelledby="discard-question" className="flex flex-wrap items-center gap-4">
            <p id="discard-question" className="w-full type-body">
              Discard your changes?
            </p>
            <Button variant="secondary" onClick={onClose}>
              Discard changes
            </Button>
            <button type="button" ref={keep} onClick={keepEditing} aria-describedby="discard-question" className={BUTTON.secondary}>
              Keep editing
            </button>
          </div>
        )}
        <div className="flex gap-4">
          <Button type="submit" variant="primary" aria-disabled={saving}>
            Save card
          </Button>
          <Button onClick={leave}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}
