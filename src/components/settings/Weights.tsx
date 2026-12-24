import { useEffect, useRef, useState } from 'react'
import type { FitReport, Optimiser } from '~/lib/shared/memory'
import { call, LONG_TIMEOUT_MS } from '../call'
import { DataTable } from '../memory/DataTable'
import { count } from '../memory/figures'
import { memoryApi } from '../memory-client'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Check } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { fitWords, measure, offerWords, when } from './words'

/** REQ-013: fitted and current weights side by side before anything is saved. */
export function Weights() {
  const { state, retry, set } = useLoad('optimiser', () => memoryApi.getOptimiser())
  return (
    <section aria-labelledby="weights" className="mt-12">
      <h3 id="weights" tabIndex={-1} data-quiet-focus className="mb-3 type-heading">
        Personal weights
      </h3>
      <p className="mb-3 max-w-measure type-body">
        The scheduler (FSRS-7) predicts when you will forget a card. Its weights can be fitted to your own reviews.
      </p>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && <Fitting optimiser={state.data} onChange={set} />}
    </section>
  )
}

function Fitting({ optimiser, onChange }: { optimiser: Optimiser; onChange: (optimiser: Optimiser) => void }) {
  const [report, setReport] = useState<FitReport | null>(null)
  const [move, setMove] = useState(false)
  const [working, setWorking] = useState('')
  const [said, setSaid] = useState({ error: '', done: '' })
  const result = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (report) result.current?.focus()
  }, [report])

  const back = () => document.getElementById('weights')?.focus()

  const fit = async () => {
    if (working) return
    setSaid({ error: '', done: '' })
    setReport(null)
    setWorking('Fitting the weights. With a long history this takes a while. Keep this window open.')
    const answer = await call(() => memoryApi.fitWeights(), { timeoutMs: LONG_TIMEOUT_MS })
    setWorking('')
    if (!answer.ok) return setSaid({ error: answer.error.message, done: '' })
    setReport(answer.data)
  }

  const change = async (request: () => ReturnType<typeof memoryApi.useWeights>, done: string) => {
    if (working) return
    setSaid({ error: '', done: '' })
    setWorking('Saving the weights and working out every card again from its history. Keep this window open.')
    const answer = await call(request, { timeoutMs: LONG_TIMEOUT_MS })
    setWorking('')
    if (!answer.ok) return setSaid({ error: `${answer.error.message} The weights were not changed.`, done: '' })
    onChange(answer.data)
    setReport(null)
    setMove(false)
    setSaid({ error: '', done })
    back()
  }
  const use = (id: string | null) => void change(() => memoryApi.useWeights({ data: { id, moveDueDates: move } }), 'Weights changed.')

  const keep = () => {
    setReport(null)
    setSaid({ error: '', done: 'Kept the current weights. Nothing was changed.' })
    back()
  }
  const accept = () => report && void change(() => memoryApi.acceptFit({ data: { fitId: report.fitId, moveDueDates: move } }), 'The fitted weights are in use.')
  const active = optimiser.sets.find((s) => s.active)

  return (
    <div className="max-w-measure">
      <p className="type-body">{offerWords(optimiser)}</p>
      {optimiser.offered && !report && (
        <Button variant="secondary" className="mt-3" aria-disabled={working !== ''} onClick={() => void fit()}>
          Fit personal weights
        </Button>
      )}

      {report && (
        <div className="mt-6 border-t border-border-strong pt-3">
          <h4 ref={result} tabIndex={-1} data-quiet-focus className="type-ui">
            Result of the fit
          </h4>
          <p className="my-2 type-reading">{fitWords(report)}</p>
          <p className="mb-2 type-data text-ink-muted">
            Both measured on the latest {count(report.measuredOn)} reviews, which were not used for fitting ({count(report.trainedOn)} were). The first review of each card has nothing to predict and is left out. Lower is better.
          </p>
          <DataTable
            caption="Current and fitted weights"
            head={['Measure', 'Current', 'Fitted']}
            rows={[
              ['Log loss', measure(report.current.logLoss), measure(report.fitted.logLoss)],
              ['RMSE', measure(report.current.rmse), measure(report.fitted.rmse)],
            ]}
          />
        </div>
      )}

      {(report || optimiser.sets.length > 0) && (
        <Check
          className="mt-4"
          label="Also move the cards that are already scheduled"
          help="Applies to a change of weights. A backup is made before the change."
          checked={move}
          onChange={(e) => setMove(e.target.checked)}
        />
      )}

      {report && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-3">
          {report.recommended ? (
            <>
              <Button variant="secondary" aria-disabled={working !== ''} onClick={() => void accept()}>
                Use the fitted weights
              </Button>
              <Button onClick={keep}>Keep the current weights</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={keep}>
                Keep the current weights
              </Button>
              <Button aria-disabled={working !== ''} onClick={() => void accept()}>
                Use the fitted weights anyway
              </Button>
            </>
          )}
        </div>
      )}

      <p role="status" className="mt-2 type-data text-ink-muted">
        {working || said.done}
      </p>
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>

      {optimiser.sets.length > 0 && (
        <>
          <h4 className="mt-4 border-b border-border-strong pb-2 type-ui">Earlier weights</h4>
          <ul>
            {optimiser.sets.map((s) => (
              <li key={s.id} className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="min-w-0">
                  <span className="block type-body">Fitted {when(s.createdAt)}</span>
                  {s.after && (
                    <span className="block type-data text-ink-muted">
                      When fitted: log loss {measure(s.after.logLoss)}, RMSE {measure(s.after.rmse)}
                    </span>
                  )}
                </span>
                {s.active ? (
                  <span className="shrink-0 type-data">in use</span>
                ) : (
                  <Button variant="secondary" className="shrink-0" aria-disabled={working !== ''} onClick={() => use(s.id)}>
                    Use<span className="sr-only"> the weights fitted {when(s.createdAt)}</span>
                  </Button>
                )}
              </li>
            ))}
            <li className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <span className="type-body">The weights that come with the app</span>
              {active ? (
                <Button variant="secondary" className="shrink-0" aria-disabled={working !== ''} onClick={() => use(null)}>
                  Use<span className="sr-only"> the weights that come with the app</span>
                </Button>
              ) : (
                <span className="shrink-0 type-data">in use</span>
              )}
            </li>
          </ul>
        </>
      )}
    </div>
  )
}
