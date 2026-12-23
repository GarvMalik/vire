/** The one place that decides where memory figures and settings come from. */
import * as impl from '~/server/memory'
import type { MemoryApi } from '~/lib/shared/memory'

export const memoryApi: MemoryApi = impl
