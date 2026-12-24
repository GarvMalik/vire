/**
 * The server functions behind `MemoryApi` (src/lib/shared/memory.ts). This module exports exactly those,
 * and nothing else. Reads are GET and writes are POST. 
 */
import { createServerFn } from '@tanstack/react-start'
import type { AcceptFitInput, SimulateInput, UseWeightsInput } from '~/lib/shared/memory'
import type { ReformulateInput, SuggestInput, SuspendInput } from '~/lib/shared/remediation'
import * as handlers from './memory-handlers.server'
import { unchecked } from './server-fn.server'

export const getMemoryStats = createServerFn({ method: 'GET' })
  .handler(handlers.getMemoryStats)

export const getLifetimeMemoryStats = createServerFn({ method: 'GET' })
  .handler(handlers.getLifetimeMemoryStats)

export const getRetentionTable = createServerFn({ method: 'GET' })
  .handler(handlers.getRetentionTable)

export const getOptimiser = createServerFn({ method: 'GET' })
  .handler(handlers.getOptimiser)

export const listLeeches = createServerFn({ method: 'GET' })
  .handler(handlers.listLeeches)

export const getSemiLeechCount = createServerFn({ method: 'GET' })
  .handler(handlers.getSemiLeechCount)

export const listSuspended = createServerFn({ method: 'GET' })
  .handler(handlers.listSuspended)

export const simulateLoad = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SimulateInput>)
  .handler(handlers.simulateLoad)

export const moveDueDates = createServerFn({ method: 'POST' })
  .handler(handlers.moveDueDates)

export const fitWeights = createServerFn({ method: 'POST' })
  .handler(handlers.fitWeights)

export const acceptFit = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof AcceptFitInput>)
  .handler(handlers.acceptFit)

export const useWeights = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof UseWeightsInput>)
  .handler(handlers.useWeights)

export const reformulate = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof ReformulateInput>)
  .handler(handlers.reformulate)

export const suggestReformulation = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SuggestInput>)
  .handler(handlers.suggestReformulation)

export const setSuspended = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SuspendInput>)
  .handler(handlers.setSuspended)
