import { modeFromEnv, resolveDataDir } from '~/db/datadir.server'
import type { AccessView } from '~/lib/shared/access'
import { ok } from '~/lib/shared/result'
import { deviceCount, readAccess } from './access.server'
import { handleNoInput } from './server-fn.server'

export const getAccess = handleNoInput<AccessView>('getAccess', () => {
  const access = readAccess(resolveDataDir(modeFromEnv()))
  return ok({ host: access?.host ?? null, devices: access ? deviceCount(access, Date.now()) : 0 })
})
