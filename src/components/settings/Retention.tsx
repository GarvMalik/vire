import { useEffect, useId, useState, type FormEvent } from 'react'
import type { LoadSimulation } from '~/lib/shared/memory'
import type { Settings } from '~/lib/shared/scheduling'
import { call, LONG_TIMEOUT_MS } from '../call'
import { Bars } from '../memory/Charts'
import { AsTable } from '../memory/DataTable'
import { loadFigure, plural, retentionNotes, retentionText } from '../memory/figures'
import { memoryApi } from '../memory-client'
import { useApplySettings } from '../shell/settings'
import { studyApi } from '../study-client'
import { Button } from '../ui/Button'
import { Check, TextField } from '../ui/Field'
import { useLoad } from '../useLoad'
import { readRetention } from './form'

/** REQ-003: the load is shown before the value is saved, and due dates move only if asked. */
export function Retention({ saved, onSaved }: { saved: Settings; onSaved: (settings: Settings) => void }) {
  const apply = useApplySettings()
  const id = useId()
  const [text, setText] = useState(() => retentionText(saved.desiredRetention))
  const [move, setMove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState({ error: '', done: '' })
  const [sim, setSim] = useState<{ value: number; data: LoadSimulation | null; error: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const value = readRetention(text)
  const workload = useLoad(`retention-table ${saved.desiredRetention} ${saved.maximumIntervalDays}`, () => memoryApi.getRetentionTable())

  // Waits for a pause, and an answer for a value that has since changed is dropped.
  useEffect(() => {
    if (value === null) return
    let current = true
    const timer = setTimeout(() => {
      void call(() => memoryApi.simulateLoad({ data: { desiredRetention: value } })).then((result) => {
        if (current) setSim(result.ok ? { value, data: result.data, error: '' } : { value, data: null, error: result.error.message })
      })
    }, 300)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [value, saved.desiredRetention, attempt])

  const type = (next: string) => {
    setText(next)
    setSaid({ error: '', done: '' })
  }
  const ready = sim !== null && sim.value === value && sim.data !== null ? sim.data : null

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (value === null) return setSaid({ error: 'Desired retention must be a number from 0.75 to 0.96.', done: '' })
    if (!ready) return setSaid({ error: 'The load is still being worked out. Save when it is shown.', done: '' })
    setBusy(true)
    setSaid({ error: '', done: '' })
    const result = await call(() => studyApi.saveSettings({ data: { ...saved, desiredRetention: value } }))
    if (!result.ok) {
      setBusy(false)
      return setSaid({ error: `${result.error.message} Nothing was saved.`, done: '' })
    }
    onSaved(result.data)
    apply(result.data)
    if (!move) {
      setBusy(false)
      return setSaid({ error: '', done: 'Saved. It applies from the next review of each card.' })
    }
    setSaid({ error: '', done: 'Saved. Moving the due dates. Keep this window open.' })
    const moved = await call(() => memoryApi.moveDueDates(), { timeoutMs: LONG_TIMEOUT_MS })
    setBusy(false)
    setMove(false)
    if (!moved.ok) return setSaid({ error: `Retention was saved, but the due dates were not moved. ${moved.error.message}`, done: '' })
    setSaid({ error: '', done: `Saved. ${plural(moved.data.moved, 'due date')} moved.` })
  }

  const figure = ready && loadFigure(ready, saved.desiredRetention)
  return (
    <form onSubmit={(e) => void save(e)} noValidate className="max-w-measure">
      <TextField
        label="Desired retention"
        help="The share of cards you want to remember when they come up, from 0.75 to 0.96."
        inputMode="decimal"
        aria-invalid={value === null}
        value={text}
        onChange={(e) => type(e.target.value)}
      />
      <input
        type="range"
        aria-label="Desired retention, slider"
        min="0.75"
        max="0.96"
        step="0.01"
        value={value ?? saved.desiredRetention}
        onChange={(e) => type(retentionText(Number(e.target.value)))}
        className="mt-2 h-target w-full accent-fjord"
      />
      {value === null && <p className="type-body">Type a number from 0.75 to 0.96.</p>}
      {value !== null &&
        retentionNotes(value, ready?.typicalInterval).map((note) => (
          <p key={note} className="mt-1 type-body">
            {note}
          </p>
        ))}
      <div className="mt-4" aria-busy={value !== null && !ready}>
        <p id={id} aria-live="polite" className="type-reading">
          {figure ? figure.sentence : value !== null && !(sim?.value === value && sim.error) ? 'Working out the reviews for the next 90 days.' : ''}
        </p>
        {sim && sim.value === value && sim.error && (
          <p role="alert" className="type-body">
            {sim.error} <Button onClick={() => setAttempt((n) => n + 1)}>Try again</Button>
          </p>
        )}
        {ready && figure && !figure.empty && (
          <div className="mt-3">
            <Bars
              name={`Chart of reviews a day for the next 90 days. ${figure.sentence} The table below holds the numbers.`}
              values={ready.days}
              top={figure.top}
              ticks={[
                { at: 0, text: 'today' },
                { at: 44, text: 'day 45' },
                { at: ready.days.length - 1, text: 'day 90' },
              ]}
            />
            <AsTable caption="Simulated reviews a day" head={['Day', 'Reviews']} rows={figure.rows} />
          </div>
        )}
      </div>
      <Check
        className="mt-4"
        label="Also move the cards that are already scheduled"
        help="Applies to future reviews only; existing due dates stay intact unless you choose to reschedule. A backup is made before any are moved."
        checked={move}
        onChange={(e) => setMove(e.target.checked)}
      />
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button type="submit" variant="secondary" aria-disabled={busy || !ready}>
          Save retention
        </Button>
        <p role="status" className="type-data text-ink-muted">
          {said.done}
        </p>
      </div>
      {workload.state.status === 'ready' && workload.state.data.rows.length > 0 && (
        <div className="mt-8 border-t border-border pt-4">
          <h3 className="type-ui">Retention vs. daily workload</h3>
          <p className="mt-1 type-data text-ink-muted">
            90-day average using your median answer time ({workload.state.data.medianSeconds}s, outliers clipped at 60s).
          </p>
          <table className="mt-3 w-full border-collapse">
            <caption className="sr-only">Projected daily reviews and study time across target retention levels</caption>
            <thead>
              <tr className="border-b border-border-strong type-data text-ink-muted">
                <th scope="col" className="py-2 pr-3 text-left">
                  Target
                </th>
                <th scope="col" className="py-2 px-3 text-right">
                  Reviews / day
                </th>
                <th scope="col" className="py-2 pl-3 text-right">
                  Est. time / day
                </th>
              </tr>
            </thead>
            <tbody>
              {workload.state.data.rows.map((row) => {
                const current = Math.abs(row.retention - saved.desiredRetention) < 0.005
                return (
                  <tr key={row.retention} className="border-b border-border">
                    <th scope="row" className={`py-2 pr-3 text-left type-data ${current ? 'text-ink' : 'text-ink-muted'}`}>
                      {Math.round(row.retention * 100)}%{current ? ' (saved)' : ''}
                    </th>
                    <td className="py-2 px-3 text-right type-data">{row.averageReviews.toFixed(1)}</td>
                    <td className="py-2 pl-3 text-right type-data">{row.estimatedMinutes.toFixed(1)} min</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </form>
  )
}

