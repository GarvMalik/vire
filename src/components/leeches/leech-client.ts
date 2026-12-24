/** The one place that decides where the wizard's data comes from. */
import * as impl from '~/server/memory'
import type { MemoryApi } from '~/lib/shared/memory'

export const leechApi: Pick<MemoryApi, 'listLeeches' | 'getSemiLeechCount' | 'reformulate' | 'suggestReformulation'> = impl
