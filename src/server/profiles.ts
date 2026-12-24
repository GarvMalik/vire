/** Server functions behind ProfilesApi (src/lib/shared/profiles.ts). Reads are GET and writes are POST. */
import { createServerFn } from '@tanstack/react-start'
import type {
  CleanSeedResetInput,
  CreateProfileInput,
  CreateSnapshotInput,
  DeleteProfileInput,
  DeleteSnapshotInput,
  MemoryResetInput,
  PinSnapshotInput,
  PromoteSnapshotInput,
  SnapshotRefInput,
  SwitchProfileInput,
} from '~/lib/shared/profiles'
import * as handlers from './profiles-handlers.server'
import { unchecked } from './server-fn.server'

export const listProfiles = createServerFn({ method: 'GET' }).handler(handlers.listProfiles)
export const listSnapshots = createServerFn({ method: 'GET' }).handler(handlers.listSnapshots)
export const getRecoveryState = createServerFn({ method: 'GET' }).handler(handlers.getRecoveryState)

export const createProfile = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof CreateProfileInput>)
  .handler(handlers.createProfile)

export const switchProfile = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SwitchProfileInput>)
  .handler(handlers.switchProfile)

export const deleteProfile = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof DeleteProfileInput>)
  .handler(handlers.deleteProfile)

export const createSnapshot = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof CreateSnapshotInput>)
  .handler(handlers.createSnapshot)

export const pinSnapshot = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof PinSnapshotInput>)
  .handler(handlers.pinSnapshot)

export const deleteSnapshot = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof DeleteSnapshotInput>)
  .handler(handlers.deleteSnapshot)

export const memoryReset = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof MemoryResetInput>)
  .handler(handlers.memoryReset)

export const cleanSeedReset = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof CleanSeedResetInput>)
  .handler(handlers.cleanSeedReset)

export const enterRecovery = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof SnapshotRefInput>)
  .handler(handlers.enterRecovery)

export const exitRecovery = createServerFn({ method: 'POST' }).handler(handlers.exitRecovery)

export const promoteSnapshot = createServerFn({ method: 'POST' })
  .validator(unchecked<typeof PromoteSnapshotInput>)
  .handler(handlers.promoteSnapshot)
