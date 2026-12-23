import { useRef, useState, type FormEvent } from 'react'
import type { NoteView } from '~/lib/shared/library'
import { call } from '../call'
import { useShortcuts } from '../keys/KeyboardProvider'
import { libraryApi } from '../library-client'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { TextArea } from '../ui/Field'
import { Kbd } from '../ui/Kbd'
import { useLoad } from '../useLoad'

/**
 * The learner's own mark (REQ-022). `D` marks or takes the mark off; a reason is optional. `note` is
 * given where the item is already read, and `onSaved` then hears what was saved.
 */
export function Doubt({ noteId, note, onSaved }: { noteId: string; note?: NoteView; onSaved?: (note: NoteView) => void }) {
  const { state, set } = useLoad(noteId, () => (note ? Promise.resolve({ ok: true as const, data: note }) : call(() => libraryApi.getNote({ data: { id: noteId } }), { quiet: true })))
  const current = note ?? (state.status === 'ready' ? state.data : null)
  const [said, setSaid] = useState('')
  const [asking, setAsking] = useState(false)
  const busy = useRef(false)
  /** Kept while the page is open, so that pressing D twice loses nothing. */
  const reason = useRef('')

  const save = async (mark: string | null) => {
    if (busy.current) return false
    busy.current = true
    const result = await call(() => libraryApi.markDoubt({ data: { id: noteId, note: mark } }))
    busy.current = false
    if (!result.ok) {
      setSaid(`${result.error.message} The mark was not changed.`)
      return false
    }
    set(result.data)
    onSaved?.(result.data)
    setSaid(mark === null ? 'Mark taken off.' : 'Marked as doubtful.')
    return true
  }

  const toggle = () => {
    if (!current) return
    if (current.doubtful) {
      reason.current = current.doubtNote ?? ''
      void save(null)
    } else void save(reason.current)
  }

  useShortcuts((command) => {
    if (command.type !== 'doubt') return false
    toggle()
    return true
  })

  if (!current) return null
  return (
    <div className="flex flex-wrap items-center gap-x-4">
      <Button onClick={toggle} aria-keyshortcuts="D">
        {current.doubtful ? 'Take the doubtful mark off' : 'Mark as doubtful'} <Kbd single>D</Kbd>
      </Button>
      {current.doubtful && <Button onClick={() => setAsking(true)}>{current.doubtNote ? 'Edit the reason' : 'Add a reason'}</Button>}
      <p aria-live="polite" className="type-data text-ink-muted">
        {said}
      </p>
      {asking && <Reason initial={current.doubtNote ?? ''} error={said} onSave={save} onClose={() => setAsking(false)} />}
    </div>
  )
}

function Reason({ initial, error, onSave, onClose }: { initial: string; error: string; onSave: (text: string) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState(initial)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (await onSave(text.trim())) onClose()
  }
  return (
    <Dialog title="Why is it doubtful?" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <TextArea data-first-focus label="Reason" help="Optional." value={text} maxLength={600} rows={4} onChange={(e) => setText(e.target.value)} />
        <p role="alert" className="type-body text-terracotta">
          {error.includes('not changed') ? error : ''}
        </p>
        <div className="mt-3 flex gap-4">
          <Button type="submit" variant="primary">
            Save reason
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}
