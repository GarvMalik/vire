/** Server handlers for multi-profile management, verified snapshots, epoch resets and Recovery Mode (REQ-6301..6309). */
import {
  createProfile as makeProfile,
  deleteProfile as removeProfile,
  listProfileSummaries,
  readRegistry,
  setActiveProfile,
  writeRegistryAtomic,
} from '~/db/profiles.server'
import {
  enterRecoveryPreview,
  INACTIVE_RECOVERY,
  preparePromoteSnapshot,
  recoveryStateOf,
} from '~/db/recovery.server'
import { memoryOnlyReset, prepareCleanSeedReset } from '~/db/reset-service.server'
import {
  createSnapshot as makeSnapshot,
  deleteSnapshotFile,
  listSnapshots as readSnapshots,
  setSnapshotPinned,
} from '~/db/snapshots.server'
import {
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
import { fail, ok, type Result } from '~/lib/shared/result'
import { activeRecovery, reopenActiveProfile, setRecoveryHandle, withDb, withDbAlone } from './db.server'
import { handle, handleNoInput } from './server-fn.server'

function asFailure(error: unknown): Result<never> {
  if (error instanceof Error && error.name === 'DataError') return fail('invalid', error.message)
  return fail('internal', 'That operation could not be completed. Your data was not changed.')
}

export const listProfiles = handleNoInput('listProfiles', () =>
  withDb((db) => Promise.resolve(ok(listProfileSummaries(db.dir)))),
)

export const createProfile = handle('createProfile', CreateProfileInput, (input) =>
  withDbAlone(async (db, now) => {
    try {
      const created = await makeProfile({ dir: db.dir, name: input.name, seeded: input.seeded, now })
      return ok(created)
    } catch (error) {
      return asFailure(error)
    }
  }),
)

export const switchProfile = handle('switchProfile', SwitchProfileInput, ({ profileId }) =>
  withDbAlone(async (db, now) => {
    try {
      const before = db.profileId
      const target = setActiveProfile(db.dir, profileId)
      const reopened = await reopenActiveProfile(now)
      if (reopened.ok) return ok(target)
      // Vire must not be left pointing at a profile that cannot be opened.
      const { name } = setActiveProfile(db.dir, before)
      await reopenActiveProfile(now)
      return fail(reopened.error.code, `${reopened.error.message} You are still in ${name}.`)
    } catch (error) {
      return asFailure(error)
    }
  }),
)

export const deleteProfile = handle('deleteProfile', DeleteProfileInput, ({ profileId, confirmSlug }) =>
  withDbAlone((db) => {
    try {
      removeProfile(db.dir, profileId, confirmSlug)
      return Promise.resolve(ok({ deleted: profileId }))
    } catch (error) {
      return Promise.resolve(asFailure(error))
    }
  }),
)

export const listSnapshots = handleNoInput('listSnapshots', () =>
  withDb((db) => Promise.resolve(ok(readSnapshots(db.dir, db.profileId)))),
)

export const createSnapshot = handle('createSnapshot', CreateSnapshotInput, (input) =>
  withDb(async (db, now) => {
    try {
      const meta = await makeSnapshot({
        dir: db.dir,
        dbFile: db.dbFile,
        profileId: db.profileId,
        snapshotClass: input.class,
        reason: input.class === 'pinned' ? 'pinned' : 'manual',
        label: input.label,
        now,
        protectedSnapshotId: activeRecovery()?.snapshotId ?? null,
      })
      return ok(meta)
    } catch (error) {
      return asFailure(error)
    }
  }),
)

export const pinSnapshot = handle('pinSnapshot', PinSnapshotInput, ({ profileId, snapshotId, pinned }) =>
  withDb((db) => {
    try {
      const meta = setSnapshotPinned(db.dir, profileId ?? db.profileId, snapshotId, pinned)
      return Promise.resolve(ok(meta))
    } catch (error) {
      return Promise.resolve(asFailure(error))
    }
  }),
)

export const deleteSnapshot = handle('deleteSnapshot', DeleteSnapshotInput, ({ profileId, snapshotId, confirmId }) =>
  withDb((db) => {
    try {
      deleteSnapshotFile(db.dir, profileId ?? db.profileId, snapshotId, confirmId, activeRecovery()?.snapshotId ?? null)
      return Promise.resolve(ok({ deleted: snapshotId }))
    } catch (error) {
      return Promise.resolve(asFailure(error))
    }
  }),
)

export const memoryReset = handle('memoryReset', MemoryResetInput, ({ keepSuspended }) =>
  withDbAlone(async (db, now) => {
    try {
      const result = await memoryOnlyReset(db, { keepSuspended }, now)
      return ok(result)
    } catch (error) {
      return asFailure(error)
    }
  }),
)

export const cleanSeedReset = handle('cleanSeedReset', CleanSeedResetInput, () =>
  withDbAlone(async (db, now) => {
    try {
      const { nextEntry, snapshot } = await prepareCleanSeedReset({
        dir: db.dir,
        profileId: db.profileId,
        liveDbFile: db.dbFile,
        now,
      })
      const reg = readRegistry(db.dir)
      writeRegistryAtomic(db.dir, {
        ...reg,
        activeProfileId: nextEntry.id,
        profiles: { ...reg.profiles, [nextEntry.id]: nextEntry },
      })
      const reopened = await reopenActiveProfile(now)
      if (!reopened.ok) return reopened
      return ok({ profile: { ...nextEntry, active: true }, snapshot })
    } catch (error) {
      return asFailure(error)
    }
  }),
)

export const getRecoveryState = handleNoInput('getRecoveryState', () =>
  Promise.resolve(ok(recoveryStateOf(activeRecovery()))),
)

export const enterRecovery = handle('enterRecovery', SnapshotRefInput, ({ profileId, snapshotId }) =>
  withDbAlone(async (db) => {
    try {
      const handle = await enterRecoveryPreview({
        dir: db.dir,
        mode: db.mode,
        liveDbFile: db.dbFile,
        profileId: profileId ?? db.profileId,
        snapshotId,
      })
      setRecoveryHandle(handle)
      return ok(recoveryStateOf(handle))
    } catch (error) {
      return asFailure(error)
    }
  }),
)

export const exitRecovery = handleNoInput('exitRecovery', () =>
  withDbAlone(() => {
    setRecoveryHandle(null)
    return Promise.resolve(ok(INACTIVE_RECOVERY))
  }),
)

export const promoteSnapshot = handle('promoteSnapshot', PromoteSnapshotInput, () =>
  withDbAlone(async (db, now) => {
    const preview = activeRecovery()
    if (!preview) return fail('invalid', 'No recovery preview is active to promote.')
    try {
      const { nextEntry, prePromoteSnapshot } = await preparePromoteSnapshot({
        dir: db.dir,
        liveDbFile: db.dbFile,
        profileId: preview.profileId,
        snapshotId: preview.snapshotId,
        now,
      })
      const reg = readRegistry(db.dir)
      writeRegistryAtomic(db.dir, {
        ...reg,
        activeProfileId: nextEntry.id,
        profiles: { ...reg.profiles, [nextEntry.id]: nextEntry },
      })
      const promotedSnapshotId = preview.snapshotId
      setRecoveryHandle(null)
      const reopened = await reopenActiveProfile(now)
      if (!reopened.ok) return reopened
      return ok({
        profile: { ...nextEntry, active: true },
        prePromoteSnapshot,
        promotedSnapshotId,
      })
    } catch (error) {
      return asFailure(error)
    }
  }),
)
