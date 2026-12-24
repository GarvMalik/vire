/**
 * Epoch-scoped Memory-Only Reset and Clean Seed Reset (REQ-6304, 6305).
 * Memory-Only Reset never deletes review_logs or drops append-only triggers.
 */
import { eq, isNull, sql } from 'drizzle-orm'
import type { MemoryResetResult, ProfileId, SnapshotMeta } from '../lib/shared/profiles'
import { assertGuards } from './migrate.server'
import type { Db } from './open.server'
import { buildFreshGenerationDb, readRegistry, type ProfileEntry } from './profiles.server'
import * as repo from './repo.server'
import * as t from './schema'
import { createSnapshot } from './snapshots.server'

/**
 * REQ-6304: Non-destructive Memory-Only Reset.
 * 1. Captures and verifies a pre-memory-reset safety snapshot (aborts on failure).
 * 2. In one transaction, closes the current study_epoch, opens a new epoch linked to the snapshot,
 *    resets FSRS scheduling columns on cards, deactivates weight_sets, and closes open sessions.
 * 3. Leaves review_logs rows and all 3 append-only triggers completely untouched.
 */
export async function memoryOnlyReset(
  db: Db,
  options: { keepSuspended: boolean },
  now: number,
): Promise<MemoryResetResult> {
  const snapshot = await createSnapshot({
    dir: db.dir,
    dbFile: db.dbFile,
    profileId: db.profileId,
    snapshotClass: 'safety',
    reason: 'pre-memory-reset',
    now,
  })

  const result = await db.write(now, () =>
    db.orm.transaction(async (tx) => {
      const settings = await repo.readSettings(tx)
      const activeWeights = await repo.activeWeights(tx)
      const weightsJson = activeWeights ? JSON.stringify(activeWeights.weights) : null

      await tx.update(t.studyEpochs).set({ endedAt: now }).where(isNull(t.studyEpochs.endedAt))
      const inserted = await tx
        .insert(t.studyEpochs)
        .values({
          startedAt: now,
          endedAt: null,
          reason: 'memory-only-reset',
          preResetSnapshotId: snapshot.id,
          fsrsVersion: 'FSRS-7',
          fsrsWeightsJson: weightsJson,
          desiredRetention: settings.desiredRetention,
        })
        .returning({ id: t.studyEpochs.id })
      const epochId = inserted[0]?.id ?? 1

      const cardUpdate = await tx.run(
        options.keepSuspended
          ? sql`UPDATE cards SET
              state = 0,
              schedule_status = 'new',
              stability = 0,
              stability_fast = 0,
              difficulty = 0,
              due_at = ${now},
              last_review_at = NULL,
              reps = 0,
              lapses = 0,
              scheduled_days = 0,
              learning_step = 0,
              success_days = 0,
              first_rating = NULL,
              misses = 0,
              leech_at = NULL,
              reformulated_at = NULL,
              buried_until_day = NULL,
              version = version + 1`
          : sql`UPDATE cards SET
              state = 0,
              schedule_status = 'new',
              stability = 0,
              stability_fast = 0,
              difficulty = 0,
              due_at = ${now},
              last_review_at = NULL,
              reps = 0,
              lapses = 0,
              scheduled_days = 0,
              learning_step = 0,
              success_days = 0,
              first_rating = NULL,
              misses = 0,
              leech_at = NULL,
              reformulated_at = NULL,
              buried_until_day = NULL,
              suspended_at = NULL,
              version = version + 1`,
      )

      await tx.update(t.weightSets).set({ active: false }).where(eq(t.weightSets.active, true))
      await tx.delete(t.settings).where(eq(t.settings.key, 'pending_weight_fit'))
      await tx.update(t.sessions).set({ endedAt: now }).where(isNull(t.sessions.endedAt))
      await tx.run(sql`UPDATE notes SET introduced_at = NULL`)

      const logRow = await tx.get<{ n: number }>(sql`SELECT count(*) AS n FROM review_logs`)
      return {
        epochId,
        cardsReset: cardUpdate.rowsAffected,
        logsPreserved: logRow?.n ?? 0,
      }
    }),
  )

  await assertGuards(db.client)
  return {
    epochId: result.epochId,
    snapshot,
    cardsReset: result.cardsReset,
    logsPreserved: result.logsPreserved,
  }
}

/**
 * REQ-6305: Prepares a Clean Seed Reset for the active profile.
 * Captures a verified pre-clean-seed safety snapshot first, then builds and verifies gen-(N+1).db.
 * The caller swaps the live connection and flips profiles.json atomically under exclusive switch lock.
 */
export async function prepareCleanSeedReset(options: {
  dir: string
  profileId: ProfileId
  liveDbFile: string
  now: number
  contentDir?: string
}): Promise<{ nextEntry: ProfileEntry; snapshot: SnapshotMeta }> {
  const snapshot = await createSnapshot({
    dir: options.dir,
    dbFile: options.liveDbFile,
    profileId: options.profileId,
    snapshotClass: 'safety',
    reason: 'pre-clean-seed',
    now: options.now,
  })

  const reg = readRegistry(options.dir)
  const current = reg.profiles[options.profileId]
  if (!current) throw new Error(`Profile ${options.profileId} is not registered.`)

  const nextGeneration = current.generation + 1
  const dbPath = await buildFreshGenerationDb({
    dir: options.dir,
    profileId: options.profileId,
    generation: nextGeneration,
    seeded: true,
    now: options.now,
    contentDir: options.contentDir,
  })

  return {
    nextEntry: { ...current, generation: nextGeneration, dbPath, seeded: true },
    snapshot,
  }
}
