/**
 * Multi-profile registry and generation-numbered database files (REQ-6301, 6302, 6305).
 * Writes data/profiles.json atomically via .tmp + flush + rename.
 * Strictly uses @libsql/client for all profile databases.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/libsql'
import { z } from 'zod'
import { ProfileId, type ProfileSummary, type SnapshotMeta } from '../lib/shared/profiles'
import { DB_FILE, DEFAULT_PROFILE_ID } from './backup.server'
import { syncContent } from './content.server'
import { DataError } from './errors.server'
import { configureConnection, connect, migrateAndCheck, migrationsFolder } from './migrate.server'
import type { Db } from './open.server'
import { createSnapshot, profileSnapshotsDir, verifyDatabaseFile } from './snapshots.server'

export const PROFILES_FILE = 'profiles.json'
export { DEFAULT_PROFILE_ID }

const ProfileEntrySchema = z.object({
  id: ProfileId,
  name: z.string().min(1).max(60),
  generation: z.number().int().min(0),
  dbPath: z.string().min(1),
  seeded: z.boolean(),
  createdAt: z.number(),
})

const RegistrySchema = z.object({
  version: z.literal(1),
  activeProfileId: ProfileId,
  profiles: z.record(z.string(), ProfileEntrySchema),
})

export type ProfileEntry = z.infer<typeof ProfileEntrySchema>
export type ProfileRegistry = z.infer<typeof RegistrySchema>

export const profilesRegistryPath = (dir: string): string => join(dir, PROFILES_FILE)
export const formatGenerationFile = (generation: number): string => `gen-${String(generation).padStart(4, '0')}.db`
export const generationRelPath = (profileId: ProfileId, generation: number): string =>
  generation === 0 && profileId === DEFAULT_PROFILE_ID ? DB_FILE : join('profiles', profileId, formatGenerationFile(generation))

export function defaultRegistry(createdAt = 0): ProfileRegistry {
  return {
    version: 1,
    activeProfileId: DEFAULT_PROFILE_ID,
    profiles: {
      [DEFAULT_PROFILE_ID]: {
        id: DEFAULT_PROFILE_ID,
        name: 'Default',
        generation: 0,
        dbPath: DB_FILE,
        seeded: true,
        createdAt,
      },
    },
  }
}

export function readRegistry(dir: string): ProfileRegistry {
  const file = profilesRegistryPath(dir)
  rmSync(`${file}.tmp`, { force: true })
  if (!existsSync(file)) return defaultRegistry()
  try {
    const parsed = RegistrySchema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
    if (!parsed.success || !parsed.data.profiles[parsed.data.activeProfileId]) {
      throw new DataError('profiles.json is invalid or missing its active profile.')
    }
    return parsed.data
  } catch (error) {
    if (error instanceof DataError) throw error
    throw new DataError('profiles.json could not be read.')
  }
}

/** Atomic write via temp file + fsync (flush: true) + renameSync (REQ-6301). */
export function writeRegistryAtomic(dir: string, registry: ProfileRegistry): void {
  mkdirSync(dir, { recursive: true })
  const file = profilesRegistryPath(dir)
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(registry, null, 2), { flush: true })
  renameSync(tmp, file)
}

export function resolveActiveProfile(dir: string): ProfileEntry {
  const reg = readRegistry(dir)
  const active = reg.profiles[reg.activeProfileId]
  if (!active) throw new DataError('Active profile is missing from profiles.json.')
  return active
}

export function resolveProfileDbPath(dir: string, entry: Pick<ProfileEntry, 'dbPath'>): string {
  const full = resolve(dir, entry.dbPath)
  if (!full.startsWith(resolve(dir))) throw new DataError('Invalid profile database path.')
  return full
}

/** The profile with that id, or the one in use. For the command line, which names profiles by id. */
export function findProfile(dir: string, profileId?: string): ProfileEntry {
  if (profileId === undefined) return resolveActiveProfile(dir)
  const found = readRegistry(dir).profiles[profileId]
  if (!found) throw new DataError(`There is no profile "${profileId}".`)
  return found
}

export function listProfileSummaries(dir: string): { activeProfileId: ProfileId; profiles: ProfileSummary[] } {
  const reg = readRegistry(dir)
  const profiles = Object.values(reg.profiles)
    .map((p) => ({ ...p, active: p.id === reg.activeProfileId }))
    .sort((a, b) => Number(b.id === DEFAULT_PROFILE_ID) - Number(a.id === DEFAULT_PROFILE_ID) || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
  return { activeProfileId: reg.activeProfileId, profiles }
}

export function slugifyProfileName(name: string, existing: ReadonlySet<string>): ProfileId {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'profile'
  if (!existing.has(base)) return base
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 34)}-${n}`
    if (!existing.has(candidate)) return candidate
  }
}

/** Lazy reaping of superseded gen-*.db files on clean startup (REQ-6301). */
export function reapSupersededGenerations(dir: string): number {
  const root = join(dir, 'profiles')
  if (!existsSync(root)) return 0
  const reg = readRegistry(dir)
  let removed = 0
  for (const profile of Object.values(reg.profiles)) {
    const folder = join(root, profile.id)
    if (!existsSync(folder)) continue
    const activeFile = basename(profile.dbPath)
    for (const name of readdirSync(folder)) {
      if (!/^gen-\d{4}\.db$/.test(name) || name === activeFile) continue
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        const target = join(folder, `${name}${suffix}`)
        if (existsSync(target)) {
          rmSync(target, { force: true })
          if (suffix === '') removed++
        }
      }
    }
  }
  return removed
}

/**
 * Migrates a legacy `<dir>/vire.db` profile (generation 0) into `<dir>/profiles/default/gen-0001.db`
 * after capturing a verified safety snapshot, leaving access.json and audio/ untouched (REQ-6301).
 */
export async function migrateLegacyProfile(dir: string, now: number): Promise<{ profile: ProfileEntry; snapshot: SnapshotMeta }> {
  const reg = readRegistry(dir)
  const current = reg.profiles[DEFAULT_PROFILE_ID]
  if (!current) throw new DataError('Default profile is missing.')
  const legacyFile = resolveProfileDbPath(dir, current)
  if (!existsSync(legacyFile)) throw new DataError('Legacy database file does not exist.')

  const snapshot = await createSnapshot({
    dir,
    dbFile: legacyFile,
    profileId: DEFAULT_PROFILE_ID,
    snapshotClass: 'safety',
    reason: 'pre-profile-migration',
    now,
  })

  const nextGen = Math.max(1, current.generation + 1)
  const relPath = generationRelPath(DEFAULT_PROFILE_ID, nextGen)
  const targetFile = join(dir, relPath)
  mkdirSync(dirname(targetFile), { recursive: true })
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${targetFile}${suffix}`, { force: true })

  const live = connect(legacyFile)
  try {
    await live.execute({ sql: 'VACUUM INTO ?', args: [targetFile] })
  } finally {
    live.close()
  }

  const migrated = connect(targetFile)
  try {
    await configureConnection(migrated)
    await migrateAndCheck(migrated, migrationsFolder())
    await migrated.execute('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    migrated.close()
  }
  await verifyDatabaseFile(targetFile)

  const updated: ProfileEntry = { ...current, generation: nextGen, dbPath: relPath }
  const nextReg: ProfileRegistry = {
    ...reg,
    profiles: { ...reg.profiles, [DEFAULT_PROFILE_ID]: updated },
  }
  writeRegistryAtomic(dir, nextReg)
  return { profile: updated, snapshot }
}

/**
 * Builds a brand-new generation DB file (`profiles/<id>/gen-NNNN.db`) with Drizzle migrations
 * and optional supplied content seeding (`seeded: true` vs Blank Profile `seeded: false`).
 */
export async function buildFreshGenerationDb(options: {
  dir: string
  profileId: ProfileId
  generation: number
  seeded: boolean
  now: number
  contentDir?: string | undefined
}): Promise<string> {
  const relPath = generationRelPath(options.profileId, options.generation)
  const file = join(options.dir, relPath)
  mkdirSync(dirname(file), { recursive: true })
  for (const suffix of ['', '-wal', '-shm', '-journal']) rmSync(`${file}${suffix}`, { force: true })

  const client = connect(file)
  try {
    await configureConnection(client)
    await migrateAndCheck(client, migrationsFolder())
    if (options.seeded) {
      const orm = drizzle(client)
      const tempDb: Db = {
        mode: 'live',
        dir: options.dir,
        profileId: options.profileId,
        dbFile: file,
        seeded: true,
        client,
        orm,
        contentSyncWarning: null,
        write: (_at, work) => work(),
        backup: () => Promise.resolve(file),
        restore: () => Promise.resolve(),
        close: () => Promise.resolve(),
      }
      await syncContent(tempDb, options.now, options.contentDir)
    }
    await client.execute('PRAGMA wal_checkpoint(TRUNCATE)')
  } finally {
    client.close()
  }
  await verifyDatabaseFile(file)
  return relPath
}

/** Creates a new isolated profile (seeded or blank) and registers it atomically in profiles.json (REQ-6301, 6305). */
export async function createProfile(options: {
  dir: string
  name: string
  seeded: boolean
  now: number
  contentDir?: string
}): Promise<ProfileSummary> {
  const reg = readRegistry(options.dir)
  const id = slugifyProfileName(options.name, new Set(Object.keys(reg.profiles)))
  const dbPath = await buildFreshGenerationDb({
    dir: options.dir,
    profileId: id,
    generation: 1,
    seeded: options.seeded,
    now: options.now,
    contentDir: options.contentDir,
  })
  const entry: ProfileEntry = {
    id,
    name: options.name.trim(),
    generation: 1,
    dbPath,
    seeded: options.seeded,
    createdAt: options.now,
  }
  writeRegistryAtomic(options.dir, {
    ...reg,
    profiles: { ...reg.profiles, [id]: entry },
  })
  return { ...entry, active: false }
}

/** Flips the active profile pointer in profiles.json atomically. Call under exclusive switch lock. */
export function setActiveProfile(dir: string, profileId: ProfileId): ProfileSummary {
  const reg = readRegistry(dir)
  const target = reg.profiles[profileId]
  if (!target) throw new DataError('That profile does not exist.')
  writeRegistryAtomic(dir, { ...reg, activeProfileId: profileId })
  return { ...target, active: true }
}

/** Deletes a non-active, non-default profile after exact slug confirmation (REQ-6309 Tier 3). */
export function deleteProfile(dir: string, profileId: ProfileId, confirmSlug: string): void {
  if (confirmSlug !== profileId) throw new DataError('Type the exact profile slug to delete it.')
  if (profileId === DEFAULT_PROFILE_ID) throw new DataError('The default profile cannot be deleted.')
  const reg = readRegistry(dir)
  if (reg.activeProfileId === profileId) throw new DataError('Switch to another profile before deleting this one.')
  if (!reg.profiles[profileId]) throw new DataError('That profile does not exist.')

  const rest = { ...reg.profiles }
  delete rest[profileId]
  writeRegistryAtomic(dir, { ...reg, profiles: rest })
  rmSync(join(dir, 'profiles', profileId), { recursive: true, force: true })
  // Nothing lists them once the profile is gone. Its backups stay, so that a deletion by mistake can be put right.
  rmSync(profileSnapshotsDir(dir, profileId), { recursive: true, force: true })
}
