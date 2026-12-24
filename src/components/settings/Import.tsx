import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { Track } from '~/lib/shared/card'
import { IMPORT_LIMIT, type Columns, type ImportBatchView, type ImportPreview } from '~/lib/shared/transfer'
import { call, LONG_TIMEOUT_MS } from '../call'
import { DataTable } from '../memory/DataTable'
import { count, plural } from '../memory/figures'
import { transferApi } from '../transfer-client'
import { Button } from '../ui/Button'
import { Check, Select, TextField } from '../ui/Field'
import { Download } from './Download'
import { addedWords, addsNothing } from './words'

type File = { name: string; text: string }
const HELP = [
  {
    name: 'instructions',
    label: 'Instructions for an AI',
    about: 'You have a file already. Give these and your file to any AI chat. It makes a CSV file that fits Vire.',
  },
  { name: 'template', label: 'Template to fill in (CSV)', about: 'You write the words yourself, in a spreadsheet. Save it as CSV UTF-8.' },
]
const KEEP_OPEN = 'Keep this window open.'

/** REQ-014: choose a file, see what it would add, then import. Nothing is saved before that. */
export function Import({ onImported }: { onImported: () => void }) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const finished = useRef<HTMLParagraphElement>(null)
  /** Only the answer to the newest preview is shown. */
  const asked = useRef(0)
  const [file, setFile] = useState<File | null>(null)
  const [track, setTrack] = useState<Track>('fi')
  const [deck, setDeck] = useState('')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [batches, setBatches] = useState<ImportBatchView[]>([])
  const importing = useRef(false)
  /** The columns asked for last, so that a control changes at once and not when the file has been read again. */
  const [asking, setAsking] = useState<Columns | null>(null)

  /** Goes up when the list of imports has changed and must be read again. */
  const [changes, setChanges] = useState(0)
  useEffect(() => {
    let current = true
    void call(() => transferApi.listImportBatches(), { quiet: true }).then((res) => {
      if (current && res.ok) setBatches(res.data)
    })
    return () => {
      current = false
    }
  }, [changes])

  const undoBatch = async (batch: ImportBatchView) => {
    if (working) return
    setError('')
    setWorking(`Undoing import of ${batch.name}.`)
    const res = await call(() => transferApi.undoImport({ data: { id: batch.id } }), { timeoutMs: LONG_TIMEOUT_MS })
    setWorking('')
    if (!res.ok) return setError(res.error.message)
    setDone(`Undid import of ${batch.name}: removed ${plural(res.data.notesRemoved, 'item')} and ${plural(res.data.cardsRemoved, 'card')}. Other reviews were kept.`)
    setChanges((n) => n + 1)
    onImported()
  }

  const look = async (chosen: File, lang: Track, columns: Columns | null) => {
    const turn = ++asked.current
    setAsking(columns)
    setError('')
    setDone('')
    setWorking(`Reading the file to see what it would add. A large one takes a few seconds. ${KEEP_OPEN}`)
    const answer = await call(() => transferApi.previewImport({ data: { ...chosen, track: lang, columns } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (turn !== asked.current) return
    setAsking(null)
    setWorking('')
    if (!answer.ok) {
      setPreview(null)
      return setError(answer.error.message)
    }
    setPreview(answer.data)
  }

  const choose = async (picked: globalThis.File | undefined) => {
    setPreview(null)
    setFile(null)
    setError('')
    setDone('')
    if (!picked) return
    let text = ''
    try {
      // The limit is in characters, and a character is at most four bytes.
      if (picked.size <= IMPORT_LIMIT * 4) text = await picked.text()
    } catch {
      return setError('The file could not be read. Choose it again.')
    }
    if (picked.size > IMPORT_LIMIT * 4 || text.length > IMPORT_LIMIT) return setError('The file is too large. The limit is 100 million characters. A longer history moves as a backup copy: see “Move to another Mac” in the README.')
    if (text === '') return setError('The file is empty.')
    const next = { name: picked.name.slice(0, 300), text }
    setFile(next)
    setDeck(picked.name.replace(/\.[a-z0-9]{1,5}$/i, '').slice(0, 200))
    void look(next, track, null)
  }

  const run = async (event: FormEvent) => {
    event.preventDefault()
    if (!file || !preview || working || importing.current) return
    const own = preview.kind !== 'vire'
    if (own && !deck.trim()) return setError('Give the deck a name.')
    importing.current = true
    setError('')
    setWorking(`Importing. A backup is made first. A large history can take up to a minute. ${KEEP_OPEN}`)
    const answer = await call(
      () => transferApi.runImport({ data: { ...file, track, columns: preview.chosen, deck: own ? deck.trim() : null, token: preview.token } }),
      { timeoutMs: LONG_TIMEOUT_MS },
    )
    importing.current = false
    setWorking('')
    if (!answer.ok) return setError(`${answer.error.message} Nothing was imported.`)
    setDone(`Imported: ${addedWords(answer.data.add)}. ${count(answer.data.skip)} already here and left as they were.`)
    setPreview(null)
    setFile(null)
    if (input.current) input.current.value = ''
    setChanges((n) => n + 1)
    onImported()
  }

  const shown = preview !== null
  useEffect(() => {
    if (shown) heading.current?.focus()
  }, [shown])
  useEffect(() => {
    if (done) finished.current?.focus()
  }, [done])

  const columns = asking ?? preview?.chosen ?? null

  return (
    <div className="max-w-measure">
      <label htmlFor={id} className="mb-1 block type-ui">
        File to import
      </label>
      <input
        ref={input}
        id={id}
        type="file"
        accept=".json,.csv,.tsv,.txt"
        aria-describedby={`${id}-help`}
        disabled={working.startsWith('Importing')}
        onChange={(e) => void choose(e.target.files?.[0])}
        className="min-h-target w-full py-2 type-data text-ink-muted file:mr-4 file:min-h-target file:cursor-pointer file:rounded-sm file:border file:border-solid file:border-control file:bg-canvas file:px-5 file:type-ui file:text-ink"
      />
      <p id={`${id}-help`} className="type-data text-ink-muted">
        A Vire export (JSON), a CSV file, or a deck exported from Anki as text. An import only adds.
      </p>

      <p role="status" className="mt-2 type-body">
        {working}
      </p>
      {done && (
        <p ref={finished} tabIndex={-1} data-quiet-focus className="mt-2 type-body">
          {done}
        </p>
      )}
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>

      {batches.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <h3 className="mb-2 type-ui">Recent imports</h3>
          <ul>
            {batches.map((batch) => (
              <li key={batch.id} className="flex flex-col gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="min-w-0">
                  <span className="block type-body">{batch.name}</span>
                  <span className="block type-data text-ink-muted">
                    {plural(batch.notes, 'item')}, {plural(batch.cards, 'card')}
                  </span>
                </span>
                <Button variant="secondary" className="shrink-0" aria-disabled={working !== ''} onClick={() => void undoBatch(batch)}>
                  Undo import<span className="sr-only"> of {batch.name}</span>
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {file && preview && (
        <form onSubmit={(e) => void run(e)} noValidate className="mt-4 border-t border-border-strong pt-3">
          <h3 ref={heading} tabIndex={-1} data-quiet-focus className="mb-3 type-ui">
            What {file.name} would do
          </h3>

          {preview.kind !== 'vire' && (
            <div className="mb-4 flex flex-col gap-3">
              <Choice
                label="Language of the file"
                value={track}
                options={[
                  ['fi', 'Finnish'],
                  ['en', 'English'],
                ]}
                onChange={(value) => {
                  const next = value as Track
                  setTrack(next)
                  void look(file, next, columns)
                }}
              />
              {columns && (
                <>
                  <Choice
                    label="Column for the front"
                    value={String(columns.front)}
                    options={preview.columns.map((name, i) => [String(i), name || `Column ${i + 1}`])}
                    onChange={(value) => void look(file, track, { ...columns, front: Number(value) })}
                  />
                  <Choice
                    label="Column for the back"
                    value={String(columns.back)}
                    options={preview.columns.map((name, i) => [String(i), name || `Column ${i + 1}`])}
                    onChange={(value) => void look(file, track, { ...columns, back: Number(value) })}
                  />
                </>
              )}
              {preview.kind === 'csv' && columns && (
                <Check
                  label="The first row names the columns"
                  help="It is then left out."
                  checked={columns.header}
                  onChange={(e) => void look(file, track, { ...columns, header: e.target.checked })}
                />
              )}
              <TextField label="Name of the new deck" value={deck} maxLength={200} onChange={(e) => setDeck(e.target.value)} />
            </div>
          )}

          <p className="type-body">Adds {addedWords(preview.add)}.</p>
          {preview.extras.length > 0 && <p className="type-body">Also reads these columns: {preview.extras.join(', ')}.</p>}
          {preview.marked > 0 && <p className="type-body">Leaves out {plural(preview.marked, 'example row', 'example rows')} that start{preview.marked === 1 ? 's' : ''} with #.</p>}
          {preview.fresh && <p className="type-body">The settings and started chapters in the file replace the ones here, because nothing has been studied here yet.</p>}
          <p className="type-body">Skips {plural(preview.skip, 'entry', 'entries')} already here.{!preview.fresh && ' Nothing here is changed.'}</p>

          {preview.problems.length > 0 && (
            <div className="mt-3">
              <h4 className="type-ui">Rows with a problem{preview.problems.length === 50 && ', the first 50'}</h4>
              <ul>
                {preview.problems.map((p, i) => (
                  <li key={i} className="border-b border-border py-1 type-data">
                    {p.line > 0 && `Line ${count(p.line)}: `}
                    {p.message}
                  </li>
                ))}
              </ul>
              <p className="mt-1 type-data text-ink-muted">The other rows are not affected.</p>
            </div>
          )}

          {preview.sample.length > 0 && (
            <div className="mt-3">
              <h4 className="type-ui">The first rows as they would be saved</h4>
              <DataTable caption="The first rows of the file" head={['Front', 'Back']} rows={preview.sample.map((s) => [s.front, s.back])} />
            </div>
          )}

          {addsNothing(preview.add) ? (
            <p className="mt-4 type-body">There is nothing to add from this file.</p>
          ) : (
            <Button type="submit" variant="secondary" className="mt-4" aria-disabled={working !== ''}>
              Import what is new
            </Button>
          )}
        </form>
      )}

      <h3 className="mt-8 type-ui">Make a file that fits</h3>
      <ul>
        {HELP.map(({ name, label, about }) => (
          <li key={name} className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <span className="type-data text-ink-muted">{about}</span>
            <Download href={`/import-help/${name}`} label={label} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: [string, string][] | string[][]; onChange: (value: string) => void }) {
  return (
    <label className="block type-ui">
      <span className="mb-1 block">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </Select>
    </label>
  )
}
