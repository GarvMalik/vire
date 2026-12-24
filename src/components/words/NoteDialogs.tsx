import { useId, useState, type FormEvent } from 'react'
import { CardAnswer, CardPrompt, Cefr, type Example } from '~/lib/shared/card'
import type { NoteView } from '~/lib/shared/library'
import { call } from '../call'
import { libraryApi } from '../library-client'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Select, TextArea, TextField } from '../ui/Field'

/** B4: inline editor for an item's lemma, gloss, part of speech, level, nuance, spoken form, and example. */
export function EditNoteDialog({ note, onSaved, onClose }: { note: NoteView; onSaved: (note: NoteView) => void; onClose: () => void }) {
  const levelId = useId()
  const first = note.detail.examples[0]
  const [lemma, setLemma] = useState(note.lemma)
  const [pos, setPos] = useState(note.pos ?? '')
  const [cefr, setCefr] = useState(note.cefr ?? '')
  const [gloss, setGloss] = useState(note.gloss ?? '')
  const [spoken, setSpoken] = useState(note.detail.spoken ?? '')
  const [pronRespelling, setPronRespelling] = useState(note.detail.pronunciation?.respelling ?? '')
  const [pronIpa, setPronIpa] = useState(note.detail.pronunciation?.ipa ?? '')
  const [pronSpoken, setPronSpoken] = useState(note.detail.pronunciation?.spokenRespelling ?? '')
  const [nuance, setNuance] = useState(note.detail.nuance ?? '')
  const [exStandard, setExStandard] = useState(first?.standard ?? '')
  const [exSpoken, setExSpoken] = useState(first?.spoken ?? '')
  const [exGloss, setExGloss] = useState(first?.gloss ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!lemma.trim()) return setError('Word or expression cannot be empty.')
    const restExamples = note.detail.examples.slice(1)
    const examples: Example[] = exStandard.trim()
      ? [
          {
            standard: exStandard.trim(),
            spoken: exSpoken.trim() || null,
            regional: first?.regional ?? null,
            gloss: exGloss.trim() || null,
            ...(first?.reworded ? { reworded: true } : {}),
          },
          ...restExamples,
        ]
      : restExamples
    const resp = pronRespelling.trim()
    const pronunciation = resp
      ? {
          respelling: resp,
          ...(pronIpa.trim() ? { ipa: pronIpa.trim() } : {}),
          ...(pronSpoken.trim() ? { spokenRespelling: pronSpoken.trim() } : {}),
        }
      : null
    setBusy(true)
    setError('')
    const result = await call(() =>
      libraryApi.editNote({
        data: {
          id: note.id,
          lemma: lemma.trim(),
          pos: pos.trim() || null,
          cefr: cefr ? Cefr.parse(cefr) : null,
          gloss: gloss.trim() || null,
          nuance: nuance.trim() || null,
          spoken: spoken.trim() || null,
          pronunciation,
          examples,
        },
      }),
    )
    setBusy(false)
    if (!result.ok) return setError(`${result.error.message} Nothing was saved.`)
    onSaved(result.data)
    onClose()
  }

  return (
    <Dialog title="Edit item" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-4">
        <TextField data-first-focus label="Word or expression" lang={note.track} value={lemma} maxLength={300} onChange={(e) => setLemma(e.target.value)} />
        <TextField label="Meaning" value={gloss} maxLength={600} onChange={(e) => setGloss(e.target.value)} />
        <div className="grid grid-cols-2 gap-4">
          <TextField label="Part of speech" value={pos} maxLength={100} onChange={(e) => setPos(e.target.value)} />
          <div>
            <label htmlFor={levelId} className="mb-1 block type-ui">
              Level
            </label>
            <Select id={levelId} value={cefr} onChange={(e) => setCefr(e.target.value)}>
              <option value="">Not set</option>
              {Cefr.options.map((level) => (
                <option key={level}>{level}</option>
              ))}
            </Select>
          </div>
        </div>
        {note.track === 'fi' && (
          <TextField label="Spoken form" lang="fi" value={spoken} maxLength={300} onChange={(e) => setSpoken(e.target.value)} />
        )}
        <TextField
          label="Pronunciation guide"
          help="Optional. Separate syllables with · and wrap stressed syllables in *asterisks* (no all-caps)."
          value={pronRespelling}
          maxLength={300}
          onChange={(e) => setPronRespelling(e.target.value)}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField label="IPA (optional)" value={pronIpa} maxLength={200} onChange={(e) => setPronIpa(e.target.value)} />
          {note.track === 'fi' && (
            <TextField label="Spoken pronunciation (optional)" value={pronSpoken} maxLength={300} onChange={(e) => setPronSpoken(e.target.value)} />
          )}
        </div>
        <TextArea label="Note" rows={3} value={nuance} maxLength={1200} onChange={(e) => setNuance(e.target.value)} />
        <TextField label="Example sentence" lang={note.track} value={exStandard} maxLength={600} onChange={(e) => setExStandard(e.target.value)} />
        {note.track === 'fi' && (
          <TextField label="Spoken example" lang="fi" value={exSpoken} maxLength={600} onChange={(e) => setExSpoken(e.target.value)} />
        )}
        <TextField label="Example meaning" value={exGloss} maxLength={600} onChange={(e) => setExGloss(e.target.value)} />
        <p className="type-data text-ink-muted">Cards that ask for this text as it stands here change with it. Their schedule stays.</p>
        <p role="alert" className="type-body text-terracotta">
          {error}
        </p>
        <div className="flex flex-wrap gap-4">
          <Button type="submit" variant="primary" aria-disabled={busy}>
            Save item
          </Button>
          <Button onClick={() => !busy && onClose()}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** B4: adds a new flip or typed card to an existing item. */
export function AddCardDialog({ note, onSaved, onClose }: { note: NoteView; onSaved: (note: NoteView) => void; onClose: () => void }) {
  const modeId = useId()
  const [mode, setMode] = useState<'flip' | 'typed'>('flip')
  const [instruction, setInstruction] = useState('What does this mean?')
  const [text, setText] = useState(note.lemma)
  const [cue, setCue] = useState('')
  const [display, setDisplay] = useState(note.gloss ?? '')
  const [noteText, setNoteText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const promptText = text.trim()
    const answerText = display.trim()
    const instr = instruction.trim()
    if (!instr || !promptText || !answerText) return setError('Instruction, prompt, and answer are required.')
    if (mode === 'typed' && !promptText.includes('___')) return setError('Prompt needs a gap for a typed card: three underscores, ___.')

    const parsedPrompt = CardPrompt.safeParse({
      lang: note.track,
      instruction: instr,
      text: promptText,
      cue: cue.trim() || null,
      gloss: null,
    })
    const parsedAnswer = CardAnswer.safeParse({
      lang: mode === 'typed' ? note.track : 'en',
      display: answerText,
      accept: [answerText],
      reject: [],
      lemma: null,
      features: null,
      form: null,
      note: noteText.trim() ? { text: noteText.trim(), contrast: null } : null,
      examples: note.detail.examples.slice(0, 1),
    })
    if (!parsedPrompt.success || !parsedAnswer.success) return setError('Check the card fields and try again.')

    setBusy(true)
    setError('')
    const result = await call(() =>
      libraryApi.addCard({ data: { noteId: note.id, mode, prompt: parsedPrompt.data, answer: parsedAnswer.data } }),
    )
    setBusy(false)
    if (!result.ok) return setError(`${result.error.message} No card was added.`)
    onSaved(result.data)
    onClose()
  }

  return (
    <Dialog title="Add card" onClose={() => !busy && onClose()}>
      <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-4">
        <div>
          <label htmlFor={modeId} className="mb-1 block type-ui">
            Card type
          </label>
          <Select
            id={modeId}
            value={mode}
            onChange={(e) => {
              const next = e.target.value === 'typed' ? 'typed' : 'flip'
              setMode(next)
              setInstruction(next === 'typed' ? 'Type the missing word' : 'What does this mean?')
            }}
          >
            <option value="flip">Flip card</option>
            <option value="typed">Typed gap card</option>
          </Select>
        </div>
        <TextField data-first-focus label="Instruction" value={instruction} maxLength={600} onChange={(e) => setInstruction(e.target.value)} />
        <TextArea
          label="Prompt"
          help={mode === 'typed' ? 'Use three underscores (___) for the gap.' : 'What is shown before reveal.'}
          lang={note.track}
          rows={2}
          value={text}
          maxLength={600}
          onChange={(e) => setText(e.target.value)}
        />
        <TextField label="Cue" help="Optional." lang={note.track} value={cue} maxLength={600} onChange={(e) => setCue(e.target.value)} />
        <TextField label="Answer" lang={mode === 'typed' ? note.track : 'en'} value={display} maxLength={600} onChange={(e) => setDisplay(e.target.value)} />
        <TextArea label="Rule note" help="Optional." rows={3} value={noteText} maxLength={900} onChange={(e) => setNoteText(e.target.value)} />
        <p role="alert" className="type-body text-terracotta">
          {error}
        </p>
        <div className="flex flex-wrap gap-4">
          <Button type="submit" variant="primary" aria-disabled={busy}>
            Add card
          </Button>
          <Button onClick={() => !busy && onClose()}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}
