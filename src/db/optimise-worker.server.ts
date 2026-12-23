/**
 * Runs the optimiser in a worker thread, so that studying goes on meanwhile.
 *
 * The worker's code is a string and the package's address is passed to it: a worker file of its own
 * would have to be bundled and copied beside the built server, and this needs neither.
 */
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { Fit } from '../lib/shared/memory'
import type { TrainingSet } from '../lib/srs/optimise'

/** `current` asks for both sets of weights to be measured on `test`. */
export type FitJob = Pick<TrainingSet, 'cards' | 'train' | 'test'> & { current: readonly number[] | null }
export type FitResult = { weights: number[]; current: Fit | null; fitted: Fit | null }

const TIMEOUT_MS = 5 * 60_000

const SOURCE = `
const { parentPort, workerData } = require('node:worker_threads')
async function run({ binding, job }) {
  const { computeParameters, FSRSBinding, FSRSBindingItem, FSRSBindingReview } = await import(binding)
  const reviews = job.cards.map((c) => c.ratings.map((rating, i) => new FSRSBindingReview(rating, c.deltas[i])))
  const build = (pairs) => {
    const items = [], cardIds = []
    for (let i = 0; i < pairs.length; i += 2) {
      items.push(new FSRSBindingItem(reviews[pairs[i]].slice(0, pairs[i + 1])))
      cardIds.push(pairs[i])
    }
    return { items, cardIds }
  }
  const train = build(job.train)
  const weights = await computeParameters(train.items, { cardIds: train.cardIds, enableShortTerm: true, numRelearningSteps: 1 })
  if (job.current === null) return { weights, current: null, fitted: null }
  const test = build(job.test)
  const measure = (w) => {
    const { logLoss, rmseBins } = new FSRSBinding(w).evaluate(test.items, test.cardIds)
    return { logLoss, rmse: rmseBins }
  }
  return { weights, current: measure([...job.current]), fitted: measure(weights) }
}
run(workerData).then(
  (result) => parentPort.postMessage({ result }),
  (error) => parentPort.postMessage({ error: String((error && error.name) || 'Error') }),
)
`

export function runFit(job: FitJob, timeoutMs = TIMEOUT_MS): Promise<FitResult> {
  const binding = pathToFileURL(createRequire(import.meta.url).resolve('@open-spaced-repetition/binding')).href
  return new Promise((resolve, reject) => {
    const worker = new Worker(SOURCE, { eval: true, workerData: { binding, job } })
    const timer = setTimeout(() => {
      reject(new Error('Fitting took too long.'))
      void worker.terminate()
    }, timeoutMs)
    const done = () => {
      clearTimeout(timer)
      void worker.terminate()
    }
    worker.once('message', (message: { result?: FitResult; error?: string }) => {
      done()
      if (message.result) resolve(message.result)
      else reject(new Error(`The optimiser failed: ${message.error}`))
    })
    worker.once('error', (error) => {
      done()
      reject(error instanceof Error ? error : new Error('The optimiser failed.'))
    })
    worker.once('exit', (code) => {
      clearTimeout(timer)
      reject(new Error(`The optimiser stopped with code ${code}.`))
    })
  })
}
