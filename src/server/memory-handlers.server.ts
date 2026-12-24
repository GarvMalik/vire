/** What each server function of `MemoryApi` does, apart from the transport. */
import * as leeches from '~/db/leech-service.server'
import * as memory from '~/db/memory-service.server'
import { modelsFromEnv } from '~/lib/ai/provider.server'
import { suggestReformulation as suggest } from '~/lib/ai/reformulate.server'
import { loadAnalyzer } from '~/lib/nlp/finnish-analyzer'
import { AcceptFitInput, SimulateInput, UseWeightsInput } from '~/lib/shared/memory'
import { ReformulateInput, SuggestInput, SuspendInput } from '~/lib/shared/remediation'
import { fail } from '~/lib/shared/result'
import { withDb } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

export const getMemoryStats = handleNoInput('getMemoryStats', () => withDb((db, now) => memory.getMemoryStats(db, null, now)))
export const getLifetimeMemoryStats = handleNoInput('getLifetimeMemoryStats', () => withDb((db, now) => memory.getMemoryStats(db, { scope: 'all' }, now)))
export const getRetentionTable = handleNoInput('getRetentionTable', () => withDb((db, now) => memory.getRetentionTable(db, null, now)))
export const moveDueDates = handleNoInput('moveDueDates', () => withDb((db, now) => memory.moveDueDates(db, null, now)))
export const getOptimiser = handleNoInput('getOptimiser', () => withDb((db, now) => memory.getOptimiser(db, null, now)))
export const fitWeights = handleNoInput('fitWeights', () => withDb((db, now) => memory.fitWeights(db, null, now)))
export const listLeeches = handleNoInput('listLeeches', () => withDb((db, now) => leeches.listLeeches(db, null, now)))
export const getSemiLeechCount = handleNoInput('getSemiLeechCount', () => withDb((db, now) => leeches.getSemiLeechCount(db, null, now)))
export const listSuspended = handleNoInput('listSuspended', () => withDb((db, now) => leeches.listSuspended(db, null, now)))

export const simulateLoad = handle('simulateLoad', SimulateInput, (input) => withDb((db, now) => memory.simulateLoad(db, input, now)))
export const acceptFit = handle('acceptFit', AcceptFitInput, (input) => withDb((db, now) => memory.acceptFit(db, input, now)))
export const useWeights = handle('useWeights', UseWeightsInput, (input) => withDb((db, now) => memory.useWeights(db, input, now)))
export const reformulate = handle('reformulate', ReformulateInput, (input) => withDb((db, now) => leeches.reformulate(db, input, now)))
export const setSuspended = handle('setSuspended', SuspendInput, (input) => withDb((db, now) => leeches.setSuspended(db, input, now)))

/** REQ-008. Asked for in the wizard only. The database is let go before the model is called. */
export const suggestReformulation = handle('suggestReformulation', SuggestInput, async ({ cardId, kind }) => {
  const list = await withDb((db, now) => leeches.listLeeches(db, null, now))
  if (!list.ok) return list
  const leech = list.data.find((l) => l.cardId === cardId)
  if (!leech) return fail('not_found', 'That card is not on the leech list.')
  const analyzer = leech.track === 'fi' ? await loadAnalyzer().catch(() => null) : null
  return suggest({ kind, leech, models: modelsFromEnv(), analyzer })
})
