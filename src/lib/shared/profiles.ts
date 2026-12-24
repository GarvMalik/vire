/** Shared contracts for multi-profile storage, verified snapshots, epoch resets and Recovery Mode (REQ-6301..6309). */
import { z } from 'zod'
import type { Result } from './result'

export const ProfileId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
export type ProfileId = z.infer<typeof ProfileId>

export const SnapshotClass = z.enum(['pinned', 'safety', 'manual', 'auto'])
export type SnapshotClass = z.infer<typeof SnapshotClass>

export type ProfileSummary = {
  id: ProfileId
  name: string
  generation: number
  dbPath: string
  seeded: boolean
  createdAt: number
  active: boolean
}

export type SnapshotCounts = {
  notes: number
  cards: number
  reviewLogs: number
  studyEpochs: number
}

export type SnapshotMeta = {
  id: string
  profileId: ProfileId
  class: SnapshotClass
  reason: string
  label: string | null
  timestamp: number
  appVersion: string
  migrationCount: number
  latestMigrationHash: string | null
  rowCounts: SnapshotCounts
  bytes: number
  sha256: string
}

export type SnapshotList = {
  profileId: ProfileId
  snapshots: SnapshotMeta[]
  totalBytes: number
  diskWarning: boolean
}

export type RecoveryCounts = {
  notes: number
  cards: number
  reviewLogs: number
}

export type RecoveryState = {
  active: boolean
  sessionId: string | null
  profileId: ProfileId | null
  snapshotId: string | null
  snapshotTimestamp: number | null
  snapshotLabel: string | null
  reason: string | null
  liveCounts: RecoveryCounts | null
  previewCounts: RecoveryCounts | null
}

export type MemoryResetResult = {
  epochId: number
  snapshot: SnapshotMeta
  cardsReset: number
  logsPreserved: number
}

export type CleanSeedResetResult = {
  profile: ProfileSummary
  snapshot: SnapshotMeta
}

export type PromoteSnapshotResult = {
  profile: ProfileSummary
  prePromoteSnapshot: SnapshotMeta
  promotedSnapshotId: string
}

export const CreateProfileInput = z.object({
  name: z.string().trim().min(1).max(60),
  seeded: z.boolean().default(true),
})

export const SwitchProfileInput = z.object({
  profileId: ProfileId,
})

export const DeleteProfileInput = z.object({
  profileId: ProfileId,
  confirmSlug: z.string().trim().min(1),
})

export const CreateSnapshotInput = z.object({
  class: z.enum(['pinned', 'manual']).default('manual'),
  label: z.string().trim().max(80).nullable().default(null),
})

export const SnapshotRefInput = z.object({
  profileId: ProfileId.optional(),
  snapshotId: z.string().regex(/^[a-zA-Z0-9._-]{1,120}$/),
})

export const PinSnapshotInput = z.object({
  profileId: ProfileId.optional(),
  snapshotId: z.string().regex(/^[a-zA-Z0-9._-]{1,120}$/),
  pinned: z.boolean(),
})

export const DeleteSnapshotInput = z.object({
  profileId: ProfileId.optional(),
  snapshotId: z.string().regex(/^[a-zA-Z0-9._-]{1,120}$/),
  confirmId: z.string().trim().min(1),
})

export const MemoryResetInput = z.object({
  keepSuspended: z.boolean().default(true),
  confirmText: z.literal('RESET'),
})

export const CleanSeedResetInput = z.object({
  confirmText: z.literal('RESET'),
})

export const PromoteSnapshotInput = z.object({
  confirmText: z.literal('PROMOTE'),
})

export interface ProfilesApi {
  listProfiles(): Promise<Result<{ activeProfileId: ProfileId; profiles: ProfileSummary[] }>>
  createProfile(args: { data: z.input<typeof CreateProfileInput> }): Promise<Result<ProfileSummary>>
  switchProfile(args: { data: z.input<typeof SwitchProfileInput> }): Promise<Result<ProfileSummary>>
  deleteProfile(args: { data: z.input<typeof DeleteProfileInput> }): Promise<Result<{ deleted: ProfileId }>>
  listSnapshots(): Promise<Result<SnapshotList>>
  createSnapshot(args: { data: z.input<typeof CreateSnapshotInput> }): Promise<Result<SnapshotMeta>>
  pinSnapshot(args: { data: z.input<typeof PinSnapshotInput> }): Promise<Result<SnapshotMeta>>
  deleteSnapshot(args: { data: z.input<typeof DeleteSnapshotInput> }): Promise<Result<{ deleted: string }>>
  memoryReset(args: { data: z.input<typeof MemoryResetInput> }): Promise<Result<MemoryResetResult>>
  cleanSeedReset(args: { data: z.input<typeof CleanSeedResetInput> }): Promise<Result<CleanSeedResetResult>>
  getRecoveryState(): Promise<Result<RecoveryState>>
  enterRecovery(args: { data: z.input<typeof SnapshotRefInput> }): Promise<Result<RecoveryState>>
  exitRecovery(): Promise<Result<RecoveryState>>
  promoteSnapshot(args: { data: z.input<typeof PromoteSnapshotInput> }): Promise<Result<PromoteSnapshotResult>>
}
