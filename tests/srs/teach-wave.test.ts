/** Phase 8.2b (R8.2b.1-R8.2b.3): Learn-Before-Test wave loop, migration 0008, zero FSRS pollution, reset, export/import, and recovery 409. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { openDatabase, type Db } from '~/db/open.server'
import { enterRecoveryPreview } from '~/db/recovery.server'
import { memoryOnlyReset } from '~/db/reset-service.server'
import { createSnapshot } from '~/db/snapshots.server'
import { loadStarter } from '~/db/starter.server'
import * as service from '~/db/study-service.server'
import { exportAs, previewImport, runImport } from '~/db/transfer-service.server'
import { studyDayOf } from '~/lib/shared/day'
import { interleaveWaves, nextWaveTeach, waveSizes, type QueueCard, type WaveCardMeta } from '~/lib/srs/queue'
import { setRecoveryHandle } from '~/server/db.server'
import * as studyHandlers from '~/server/study-handlers.server'
import { at, cleanUp, grade, rows, unwrap } from './helpers'

const dirs: string[] = []
const makeDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'vire-p82b-'))
  dirs.push(d)
  return d
}

afterAll(async () => {
  await cleanUp()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

async function exportJson(db: Db): Promise<string> {
  let out = ''
  for await (const chunk of exportAs(db, 'json')) out += chunk
  return out
}

describe('Phase 8.2b pure wave interleaver (R8.2b.2)', () => {
  it('waveSizes splits unseen items into rhythmic 3-4 card waves (dividing 6 and 9 evenly)', () => {
    expect(waveSizes(0)).toEqual([])
    expect(waveSizes(1)).toEqual([1])
    expect(waveSizes(3)).toEqual([3])
    expect(waveSizes(4)).toEqual([4])
    expect(waveSizes(5)).toEqual([3, 2])
    expect(waveSizes(6)).toEqual([3, 3])
    expect(waveSizes(7)).toEqual([4, 3])
    expect(waveSizes(8)).toEqual([4, 4])
    expect(waveSizes(9)).toEqual([3, 3, 3])
    expect(waveSizes(10)).toEqual([4, 3, 3])
  })

  it('interleaveWaves deterministically shuffles each wave, avoids 0-lag last-taught-first, and mixes due cards across waves', () => {
    const day = studyDayOf(at(10))
    const mk = (id: string, state: number, introducedAt: number | null, pos: number): QueueCard => ({
      id,
      noteId: `n-${id}`,
      track: 'en',
      stage: state === 0 ? 'new' : 'settled',
      state,
      dueAt: at(10),
      retrievability: state === 0 ? 0 : 0.85,
      collectionId: 'col-1',
      collectionPosition: 1,
      notePosition: pos,
      tier: 1,
      reps: state === 0 ? 0 : 3,
      introducedAt,
    })
    const ordered = [
      mk('n1', 0, null, 1),
      mk('n2', 0, null, 2),
      mk('n3', 0, null, 3),
      mk('n4', 0, null, 4),
      mk('n5', 0, null, 5),
      mk('n6', 0, null, 6),
      mk('d1', 2, at(1), 10),
      mk('d2', 2, at(1), 11),
    ]
    const first = interleaveWaves({ ordered, studyDay: day })
    const second = interleaveWaves({ ordered, studyDay: day })
    expect(first.map((c) => c.id)).toEqual(second.map((c) => c.id))
    expect(first).toHaveLength(8)
    // Wave 1 (first 4 entries: 3 unseen + 1 due) contains only {n1, n2, n3, d1} and never puts n3 first.
    const w1 = first.slice(0, 4).map((c) => c.id)
    expect(new Set(w1)).toEqual(new Set(['n1', 'n2', 'n3', 'd1']))
    expect(w1.filter((id) => id.startsWith('n'))[0]).not.toBe('n3')
    // Wave 2 (last 4 entries: 3 unseen + 1 due) contains only {n4, n5, n6, d2}.
    const w2 = first.slice(4).map((c) => c.id)
    expect(new Set(w2)).toEqual(new Set(['n4', 'n5', 'n6', 'd2']))
  })

  it('nextWaveTeach advances 1..3 in Wave 1, pauses during Wave 1 testing, then resumes Wave 2 Teach', () => {
    const queue = ['n2', 'n1', 'n3', 'n5', 'n4', 'n6']
    const baseMeta = (id: string, pos: number, introducedAt: number | null, state = 0, firstReviewed = false): [string, WaveCardMeta] => [
      id,
      { id, state, reps: state === 0 ? 0 : 1, introducedAt, firstReviewedInSession: firstReviewed, collectionPosition: 1, tier: 1, notePosition: pos },
    ]
    // Wave 1 start: teaches in notePosition order (n1 -> n2 -> n3).
    const m1 = new Map([
      baseMeta('n1', 1, null), baseMeta('n2', 2, null), baseMeta('n3', 3, null),
      baseMeta('n4', 4, null), baseMeta('n5', 5, null), baseMeta('n6', 6, null),
    ])
    expect(nextWaveTeach({ sessionQueue: queue, liveIds: new Set(queue), meta: m1, sessionStartedAt: 100 })).toEqual({
      cardId: 'n1', waveIndex: 1, waveTotal: 3,
    })
    // After n1, n2, n3 are introduced, Wave 1 switches to retrieval testing (returns null).
    const m2 = new Map([
      baseMeta('n1', 1, 101), baseMeta('n2', 2, 102), baseMeta('n3', 3, 103),
      baseMeta('n4', 4, null), baseMeta('n5', 5, null), baseMeta('n6', 6, null),
    ])
    expect(nextWaveTeach({ sessionQueue: queue, liveIds: new Set(queue), meta: m2, sessionStartedAt: 100 })).toBeNull()
    // After n1 is graded (still n2, n3 left in Wave 1), stays null so Wave 2 does NOT interrupt Wave 1 testing.
    const m3 = new Map([
      baseMeta('n1', 1, 101, 1, true), baseMeta('n2', 2, 102), baseMeta('n3', 3, 103),
      baseMeta('n4', 4, null), baseMeta('n5', 5, null), baseMeta('n6', 6, null),
    ])
    expect(nextWaveTeach({ sessionQueue: queue, liveIds: new Set(['n2', 'n3', 'n5', 'n4', 'n6']), meta: m3, sessionStartedAt: 100 })).toBeNull()
    // Once all 3 Wave 1 cards are graded, Wave 2 begins teaching n4 (1 of 3).
    const m4 = new Map([
      baseMeta('n1', 1, 101, 1, true), baseMeta('n2', 2, 102, 1, true), baseMeta('n3', 3, 103, 1, true),
      baseMeta('n4', 4, null), baseMeta('n5', 5, null), baseMeta('n6', 6, null),
    ])
    expect(nextWaveTeach({ sessionQueue: queue, liveIds: new Set(['n5', 'n4', 'n6']), meta: m4, sessionStartedAt: 100 })).toEqual({
      cardId: 'n4', waveIndex: 1, waveTotal: 3,
    })
  })
})

describe('Phase 8.2b DB & service integration (R8.2b.1-R8.2b.3)', () => {
  it('R8.2b.3 Teach step writes ZERO review_logs and ZERO FSRS changes, K pins immediate test, and Cram never injects Teach', async () => {
    const db = await openDatabase({ mode: 'test', dir: makeDir(), now: at(1), contentDir: resolve('src/content') })
    try {
      const [pack] = await rows<{ id: string }>(db, "SELECT id FROM collections WHERE content_key = 'en.pack.slang-british-daily'")
      const cardsBefore = await rows<Record<string, unknown>>(
        db,
        'SELECT id, state, stability, stability_fast, difficulty, due_at, reps, lapses FROM cards ORDER BY id',
      )

      // Start Lane A scheduled session with 6 unseen items -> Wave 1 is 3 items, Wave 2 is 3 items.
      const s0 = unwrap(await service.startScopedSession(db, { collectionId: pack!.id, practiceMode: 'scheduled', maxNew: 6 }, at(1, 10)))
      expect(s0.teach).not.toBeNull()
      expect(s0.teach?.waveIndex).toBe(1)
      expect(s0.teach?.waveTotal).toBe(3)
      expect(s0.teach?.pronunciation.standard?.respelling).toContain('*')

      // Teach item 1 via "Got it, test me next" (testNow: false).
      const s1 = unwrap(await service.markIntroduced(db, { sessionId: s0.sessionId, cardId: s0.teach!.cardId, testNow: false }, at(1, 10, 1)))
      expect(s1.teach?.waveIndex).toBe(2)
      expect(s1.teach?.waveTotal).toBe(3)
      expect((await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]?.n).toBe(0)
      expect(await rows<Record<string, unknown>>(db, 'SELECT id, state, stability, stability_fast, difficulty, due_at, reps, lapses FROM cards ORDER BY id')).toEqual(cardsBefore)

      // Item 2 via "I already know this" (testNow: true) -> immediately enters retrieval test for that exact card.
      const knowCardId = s1.teach!.cardId
      const s2 = unwrap(await service.markIntroduced(db, { sessionId: s0.sessionId, cardId: knowCardId, testNow: true }, at(1, 10, 2)))
      expect(s2.teach).toBeNull()
      expect(s2.current?.id).toBe(knowCardId)

      // Grade that card Good -> resumes Teach for item 3 of Wave 1.
      const s3 = await grade(db, s2, 3, at(1, 10, 3))
      expect(s3.teach).not.toBeNull()
      expect(s3.teach?.waveIndex).toBe(3)
      expect(s3.teach?.waveTotal).toBe(3)

      // Teach item 3 -> Wave 1 now moves to mixed quiz (teach === null).
      const s4 = unwrap(await service.markIntroduced(db, { sessionId: s0.sessionId, cardId: s3.teach!.cardId, testNow: false }, at(1, 10, 4)))
      expect(s4.teach).toBeNull()
      expect(s4.current).not.toBeNull()

      // Grade remaining 2 cards of Wave 1 -> Wave 2 Teach (1 of 3) automatically starts!
      const s5 = await grade(db, s4, 3, at(1, 10, 5))
      expect(s5.teach).toBeNull()
      const s6 = await grade(db, s5, 3, at(1, 10, 6))
      expect(s6.teach).not.toBeNull()
      expect(s6.teach?.waveIndex).toBe(1)
      expect(s6.teach?.waveTotal).toBe(3)

      // Focused Cram NEVER injects Teach steps even on unseen notes.
      const cram = unwrap(await service.startScopedSession(db, { collectionId: pack!.id, practiceMode: 'cram', preset: 'all' }, at(1, 11)))
      expect(cram.teach).toBeNull()
      expect(cram.current).not.toBeNull()

      // Turning introduceBeforeTest off disables Teach steps cleanly.
      const curSettings = unwrap(await service.getSettings(db, null, at(1, 12)))
      unwrap(await service.saveSettings(db, { ...curSettings, introduceBeforeTest: false }, at(1, 12)))
      const noTeach = unwrap(await service.getSession(db, { sessionId: s0.sessionId }, at(1, 12)))
      expect(noTeach.teach).toBeNull()
    } finally {
      await db.close()
    }
  })

  it('R8.2b.1 Memory-Only Reset clears notes.introduced_at without touching review_logs, export/import carries introduced_at, and Recovery Mode blocks markIntroduced with 409', async () => {
    const dirA = makeDir()
    const dirB = makeDir()
    const dbA = await openDatabase({ mode: 'test', dir: dirA, now: at(1), contentDir: join(dirA, 'none') })
    try {
      await loadStarter(dbA, at(1))
      const session = unwrap(await service.startSession(dbA, null, at(1, 10)))
      expect(session.teach).not.toBeNull()
      const taughtNoteId = session.teach!.noteId
      const taughtCardId = session.teach!.cardId
      unwrap(await service.markIntroduced(dbA, { sessionId: session.sessionId, cardId: taughtCardId, testNow: true }, at(1, 10, 1)))
      const afterPin = unwrap(await service.getSession(dbA, { sessionId: session.sessionId }, at(1, 10, 2)))
      await grade(dbA, afterPin, 3, at(1, 10, 2))

      const [introBefore] = await rows<{ introduced_at: number | null }>(dbA, `SELECT introduced_at FROM notes WHERE id = '${taughtNoteId}'`)
      expect(introBefore?.introduced_at).toBe(at(1, 10, 1))

      // Export & import into dbB preserves introduced_at cleanly.
      const exported = await exportJson(dbA)
      const dbB = await openDatabase({ mode: 'test', dir: dirB, now: at(1), contentDir: join(dirB, 'none') })
      try {
        const preview = await previewImport(dbB, { name: 'p82b.json', text: exported, columns: null, track: 'fi' }, at(1, 11))
        expect(preview.ok).toBe(true)
        if (preview.ok) {
          const applied = await runImport(dbB, { name: 'p82b.json', text: exported, columns: null, track: 'fi', deck: null, token: preview.data.token }, at(1, 11))
          expect(applied.ok).toBe(true)
        }
        const [importedIntro] = await rows<{ introduced_at: number | null }>(dbB, `SELECT introduced_at FROM notes WHERE id = '${taughtNoteId}'`)
        expect(importedIntro?.introduced_at).toBe(at(1, 10, 1))
      } finally {
        await dbB.close()
      }

      // Memory-Only Reset clears notes.introduced_at = NULL while leaving review_logs intact.
      const reset = await memoryOnlyReset(dbA, { keepSuspended: true }, at(2))
      expect(reset.logsPreserved).toBe(1)
      const [introAfterReset] = await rows<{ n: number }>(dbA, 'SELECT count(*) AS n FROM notes WHERE introduced_at IS NOT NULL')
      expect(introAfterReset?.n).toBe(0)

      // Recovery Mode blocks markIntroduced with HTTP 409 RECOVERY_MODE_READ_ONLY.
      const snap = await createSnapshot({ dir: dirA, dbFile: dbA.dbFile, profileId: dbA.profileId, snapshotClass: 'manual', reason: 'p82b-rec', now: at(2, 10) })
      const handle = await enterRecoveryPreview({ dir: dirA, mode: 'test', liveDbFile: dbA.dbFile, profileId: dbA.profileId, snapshotId: snap.id })
      setRecoveryHandle(handle)
      try {
        let caught: unknown
        try {
          await studyHandlers.markIntroduced({ data: { sessionId: session.sessionId, cardId: taughtCardId, testNow: false } })
        } catch (err) {
          caught = err
        }
        expect(caught).toBeInstanceOf(Response)
        expect((caught as Response).status).toBe(409)
        const body = (await (caught as Response).json()) as { error?: { code?: string } }
        expect(body.error?.code).toBe('RECOVERY_MODE_READ_ONLY')
      } finally {
        setRecoveryHandle(null)
      }
    } finally {
      await dbA.close()
    }
  })
})
