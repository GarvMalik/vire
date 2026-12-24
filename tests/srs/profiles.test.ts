/** REQ-6301, 6302, 6305: Multi-profile isolation, generation-numbered storage, legacy migration, and blank profiles. */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import * as library from '~/db/library-service.server'
import { openDatabase } from '~/db/open.server'
import {
  createProfile,
  deleteProfile,
  listProfileSummaries,
  migrateLegacyProfile,
  readRegistry,
  reapSupersededGenerations,
  setActiveProfile,
  writeRegistryAtomic,
} from '~/db/profiles.server'
import { createSnapshot, listSnapshots, profileSnapshotsDir } from '~/db/snapshots.server'
import { at, cleanUp, grade, rows, start, tempDir, unwrap } from './helpers'
import { fixture, writeContent } from './content-fixtures'

afterAll(cleanUp)

describe('multi-profile storage and isolation', () => {
  it('REQ-6301 migrates legacy vire.db into profiles/default/gen-0001.db after a safety snapshot, preserving access.json and audio/', async () => {
    const dir = tempDir()
    const contentDir = writeContent(fixture())
    mkdirSync(join(dir, 'audio'), { recursive: true })
    writeFileSync(join(dir, 'access.json'), '{"host":"test"}')
    writeFileSync(join(dir, 'audio', 'clip.mp3'), 'audio-bytes')

    const db = await openDatabase({ mode: 'test', dir, now: at(1), contentDir })
    const alpha = unwrap(await library.listCollections(db, null, at(1))).find((c) => c.title === 'Alpha')!
    unwrap(await library.startCollection(db, { id: alpha.id, started: true }, at(1)))
    const view = await start(db, at(1))
    await grade(db, view, 3, at(1))
    await db.close()

    const { profile, snapshot } = await migrateLegacyProfile(dir, at(2))
    expect(profile.id).toBe('default')
    expect(profile.generation).toBe(1)
    expect(profile.dbPath).toBe('profiles/default/gen-0001.db')
    expect(existsSync(join(dir, 'profiles/default/gen-0001.db'))).toBe(true)
    expect(existsSync(join(dir, 'profiles.json'))).toBe(true)
    expect(snapshot.class).toBe('safety')
    expect(snapshot.reason).toBe('pre-profile-migration')
    expect(listSnapshots(dir, 'default').snapshots.map((s) => s.id)).toContain(snapshot.id)

    // access.json and audio/ are untouched.
    expect(existsSync(join(dir, 'access.json'))).toBe(true)
    expect(existsSync(join(dir, 'audio', 'clip.mp3'))).toBe(true)

    // Reopening the folder opens the migrated generation with review logs intact.
    const reopened = await openDatabase({ mode: 'test', dir, now: at(2), contentDir })
    try {
      expect(reopened.dbFile).toBe(join(dir, 'profiles/default/gen-0001.db'))
      expect(await rows<{ n: number }>(reopened, 'SELECT count(*) AS n FROM review_logs')).toEqual([{ n: 1 }])
    } finally {
      await reopened.close()
    }
  })

  it('REQ-6305 creates an isolated blank profile (0 seeded cards) and deletes non-active profiles only with exact slug', async () => {
    const dir = tempDir()
    const contentDir = writeContent(fixture())

    const blank = await createProfile({ dir, name: 'Exam Sandbox', seeded: false, now: at(1), contentDir })
    expect(blank.id).toBe('exam-sandbox')
    expect(blank.seeded).toBe(false)
    expect(blank.dbPath).toBe('profiles/exam-sandbox/gen-0001.db')

    setActiveProfile(dir, blank.id)
    const db = await openDatabase({ mode: 'test', dir, now: at(1), contentDir })
    try {
      expect(db.profileId).toBe('exam-sandbox')
      expect(db.seeded).toBe(false)
      expect(await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM notes')).toEqual([{ n: 0 }])
      expect(await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM cards')).toEqual([{ n: 0 }])
    } finally {
      await db.close()
    }

    // Cannot delete active profile or default profile or with wrong slug.
    expect(() => deleteProfile(dir, blank.id, blank.id)).toThrow(/Switch to another profile/)
    setActiveProfile(dir, 'default')
    expect(() => deleteProfile(dir, 'default', 'default')).toThrow(/default profile cannot be deleted/)
    expect(() => deleteProfile(dir, blank.id, 'wrong-slug')).toThrow(/exact profile slug/)

    await createSnapshot({ dir, dbFile: join(dir, blank.dbPath), profileId: blank.id, snapshotClass: 'pinned', reason: 'pin', now: at(2) })
    const others = listSnapshots(dir, 'default').snapshots.length
    expect(existsSync(profileSnapshotsDir(dir, blank.id))).toBe(true)
    deleteProfile(dir, blank.id, blank.id)
    // R7.1.2: its snapshots go with it, although they are read-only files, and nobody else's do.
    expect(existsSync(profileSnapshotsDir(dir, blank.id))).toBe(false)
    expect(listSnapshots(dir, 'default').snapshots).toHaveLength(others)
    expect(listProfileSummaries(dir).profiles.map((p) => p.id)).toEqual(['default'])
    expect(existsSync(join(dir, 'profiles', blank.id))).toBe(false)
  })

  it('REQ-6301 lazily reaps superseded gen-*.db files on clean startup without touching active generation', async () => {
    const dir = tempDir()
    const contentDir = writeContent(fixture())
    const created = await createProfile({ dir, name: 'Work', seeded: false, now: at(1), contentDir })
    const gen1 = join(dir, 'profiles', created.id, 'gen-0001.db')
    const gen2 = join(dir, 'profiles', created.id, 'gen-0002.db')
    writeFileSync(gen2, 'placeholder')
    const reg = readRegistry(dir)
    writeRegistryAtomic(dir, {
      ...reg,
      profiles: {
        ...reg.profiles,
        [created.id]: { ...reg.profiles[created.id]!, generation: 2, dbPath: `profiles/${created.id}/gen-0002.db` },
      },
    })
    const removed = reapSupersededGenerations(dir)
    expect(removed).toBe(1)
    expect(existsSync(gen1)).toBe(false)
    expect(existsSync(gen2)).toBe(true)
  })
})
