/** Phase 8.2 (R8.2.1-R8.2.5): additive migration 0007, dual-lane scoped practice, quick bury, and transfer/recovery guardrails. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { exportAs, previewImport, runImport } from '~/db/transfer-service.server'
import { assertGuards } from '~/db/migrate.server'
import { openDatabase, type Db } from '~/db/open.server'
import { enterRecoveryPreview } from '~/db/recovery.server'
import { memoryOnlyReset } from '~/db/reset-service.server'
import { createSnapshot } from '~/db/snapshots.server'
import { loadStarter } from '~/db/starter.server'
import * as service from '~/db/study-service.server'
import { DAY_MS, studyDayOf } from '~/lib/shared/day'
import { buildCramQueue, buildScopedQueue } from '~/lib/srs/queue'
import { setRecoveryHandle } from '~/server/db.server'
import * as studyHandlers from '~/server/study-handlers.server'
import { at, cleanUp, grade, rows, seeded, start, undo, unwrap } from './helpers'

const dirs: string[] = []
const makeDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'vire-p82-'))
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

describe('Phase 8.2 pure queue builders (R8.2.2-R8.2.4)', () => {
  it('R8.2.2 buildScopedQueue honors Tier 1->2->3 order, sibling burying, maxNew, and excludes snoozed cards', () => {
    const now = at(10)
    const day = studyDayOf(now)
    const mk = (id: string, noteId: string, tier: number | null, pos: number, buriedUntilDay: string | null = null) => ({
      id,
      noteId,
      track: 'en' as const,
      stage: 'new' as const,
      state: 0,
      dueAt: now,
      retrievability: 0,
      collectionId: 'col-1',
      collectionPosition: 1,
      notePosition: pos,
      tier,
      buriedUntilDay,
    })
    const q = buildScopedQueue({
      cards: [
        mk('t3', 'n1', 3, 0),
        mk('t1-a', 'n2', 1, 5),
        mk('t1-b', 'n2', 1, 5), // sibling of t1-a
        mk('snoozed', 'n3', 1, 1, '2026-12-11'),
        mk('t2', 'n4', 2, 2),
      ],
      gradedToday: [],
      maxNew: 2,
      now,
      studyDay: day,
    })
    expect(q.ids).toEqual(['t1-a', 't2'])
    expect(q.fresh).toBe(2)
    expect(q.due).toBe(0)
  })

  it('R8.2.3 buildCramQueue orders shakiest by ascending S90 and recent_lapses by lapsed cards only', () => {
    const cards = [
      { id: 'c-new', noteId: 'n1', state: 0, s90: 0, tier: 1, notePosition: 0, place: 0, recentLapse: false },
      { id: 'c-strong', noteId: 'n2', state: 2, s90: 30, tier: 1, notePosition: 1, place: 0, recentLapse: false },
      { id: 'c-shaky', noteId: 'n3', state: 2, s90: 1.5, tier: 2, notePosition: 2, place: 0, recentLapse: true },
      { id: 'c-mid', noteId: 'n4', state: 2, s90: 6.0, tier: 1, notePosition: 3, place: 0, recentLapse: false },
    ]
    expect(buildCramQueue({ cards, preset: 'all' })).toEqual(['c-new', 'c-strong', 'c-mid', 'c-shaky'])
    expect(buildCramQueue({ cards, preset: 'shakiest' })).toEqual(['c-shaky', 'c-mid', 'c-strong'])
    expect(buildCramQueue({ cards, preset: 'recent_lapses' })).toEqual(['c-shaky'])
  })
})

describe('Phase 8.2 DB migration 0007, Lane A/B isolation, bury, transfer & recovery', () => {
  it('R8.2.1 enforces append-only triggers on practice_logs while allowing rolled_back_at updates', async () => {
    const db = await seeded(at(1))
    await assertGuards(db.client)
    const [card] = await rows<{ id: string }>(db, 'SELECT id FROM cards LIMIT 1')
    const id = uuidv7()
    const attemptId = uuidv7()
    await db.write(at(1), () =>
      db.client.execute({
        sql: `INSERT INTO practice_logs (id, card_id, session_id, attempt_id, collection_id, reason, rating, reviewed_at, study_day, duration_ms, answer_text, epoch_id, rolled_back_at)
              VALUES (?, ?, NULL, ?, NULL, 'cram', 3, ?, '2026-12-01', 1200, NULL, 1, NULL)`,
        args: [id, card!.id, attemptId, at(1)],
      }),
    )
    await expect(db.client.execute({ sql: 'DELETE FROM practice_logs WHERE id = ?', args: [id] })).rejects.toThrow(/append-only/)
    await expect(db.client.execute({ sql: 'UPDATE practice_logs SET rating = 1 WHERE id = ?', args: [id] })).rejects.toThrow(/append-only/)
    await expect(db.client.execute({ sql: 'UPDATE practice_logs SET epoch_id = 2 WHERE id = ?', args: [id] })).rejects.toThrow(/append-only/)
    await expect(
      db.client.execute({
        sql: `INSERT OR REPLACE INTO practice_logs (id, card_id, session_id, attempt_id, collection_id, reason, rating, reviewed_at, study_day, duration_ms, answer_text, epoch_id, rolled_back_at)
              VALUES (?, ?, NULL, ?, NULL, 'cram', 1, ?, '2026-12-01', 1200, NULL, 1, NULL)`,
        args: [id, card!.id, attemptId, at(1)],
      }),
    ).rejects.toThrow(/append-only/)
    // Only rolled_back_at update is permitted.
    await db.client.execute({ sql: 'UPDATE practice_logs SET rolled_back_at = ? WHERE id = ?', args: [at(1) + 5000, id] })
    const [updated] = await rows<{ rolled_back_at: number | null }>(db, `SELECT rolled_back_at FROM practice_logs WHERE id = '${id}'`)
    expect(updated?.rolled_back_at).toBe(at(1) + 5000)
  })

  it('R8.2.2 Lane A auto-starts an unstarted pack, respects maxNew past Today global cap, and graduates cards into Today', async () => {
    const db = await openDatabase({ mode: 'test', dir: makeDir(), now: at(1), contentDir: resolve('src/content') })
    try {
      // Lower Today's English newPerDay to 0 so Today cannot introduce English new cards on its own.
      const currentSettings = unwrap(await service.getSettings(db, null, at(1)))
      unwrap(await service.saveSettings(db, { ...currentSettings, newPerDay: { fi: 10, en: 0 } }, at(1)))

      const [pack] = await rows<{ id: string; started_at: number | null }>(
        db,
        "SELECT id, started_at FROM collections WHERE content_key = 'en.pack.slang-british-daily'",
      )
      expect(pack?.started_at).toBeNull()

      // Start Lane A scheduled session for this pack with maxNew = 3.
      const scoped = unwrap(await service.startScopedSession(db, { collectionId: pack!.id, practiceMode: 'scheduled', maxNew: 3 }, at(1)))
      expect(scoped.practiceMode).toBe('scheduled')
      expect(scoped.scopedCollection?.id).toBe(pack!.id)
      expect(scoped.remaining).toBe(3)
      expect(scoped.current).not.toBeNull()

      // Collection was automatically marked started.
      const [afterStart] = await rows<{ started_at: number | null }>(
        db,
        "SELECT started_at FROM collections WHERE content_key = 'en.pack.slang-british-daily'",
      )
      expect(afterStart?.started_at).toBe(at(1))

      // Grade one card Good (10m step), then resume at +15m and graduate it to +1d; verify it enters Today tomorrow.
      const cardId = scoped.current!.id
      const v1 = await grade(db, scoped, 3, at(1, 10, 0))
      expect(v1.done).toBe(1)
      const resumed = unwrap(await service.startScopedSession(db, { collectionId: pack!.id, practiceMode: 'scheduled', maxNew: 3 }, at(1, 10, 15)))
      expect(resumed.current?.id).toBe(cardId)
      const v2 = await grade(db, resumed, 3, at(1, 10, 15))
      expect(v2.done).toBe(2)

      const [logCount] = await rows<{ n: number }>(db, `SELECT count(*) AS n FROM review_logs WHERE card_id = '${cardId}'`)
      expect(logCount?.n).toBe(2)
      const [practiceCount] = await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM practice_logs')
      expect(practiceCount?.n).toBe(0)

      // Next day, Today's due English count includes this graduated card.
      const tomorrowToday = unwrap(await service.getToday(db, null, at(2, 10, 0)))
      expect(tomorrowToday.due.en).toBeGreaterThanOrEqual(1)
    } finally {
      await db.close()
    }
  })

  it('R8.2.3 Lane B Cram writes strictly to practice_logs, leaves cards FSRS & review_logs invariant, re-queues Again +3, supports presets, and supports undo', async () => {
    const db = await openDatabase({ mode: 'test', dir: makeDir(), now: at(1), contentDir: resolve('src/content') })
    try {
      const [chapter] = await rows<{ id: string }>(db, "SELECT id FROM collections WHERE content_key = 'fi.sentences.possession'")
      const cardsBefore = await rows<Record<string, unknown>>(
        db,
        `SELECT id, state, stability, stability_fast, difficulty, due_at, reps, lapses, misses, leech_at, success_days, scheduled_days, last_review_at
         FROM cards ORDER BY id`,
      )
      const reviewLogsBefore = (await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]?.n ?? 0

      // Cram all cards in the chapter.
      const cram = unwrap(await service.startScopedSession(db, { collectionId: chapter!.id, practiceMode: 'cram', preset: 'all' }, at(1)))
      expect(cram.practiceMode).toBe('cram')
      expect(cram.scopedCollection?.id).toBe(chapter!.id)
      expect(cram.remaining).toBeGreaterThanOrEqual(6)

      // Rate first card Again (1): should re-queue 3 positions later inside this session only.
      const firstId = cram.current!.id
      const afterAgain = await grade(db, cram, 1, at(1, 10, 1))
      expect(afterAgain.done).toBe(1)
      expect(afterAgain.remaining).toBe(cram.remaining) // consumed 1, re-inserted 1

      // Advance 3 more cards (Good); the 4th shown after Again must be firstId again.
      let cur = afterAgain
      const seenIds: string[] = []
      for (let i = 0; i < 3; i++) {
        seenIds.push(cur.current!.id)
        cur = await grade(db, cur, 3, at(1, 10, 2 + i))
      }
      expect(seenIds).not.toContain(firstId)
      expect(cur.current?.id).toBe(firstId)

      // Undo the last Good grade in Cram: marks practice_logs.rolled_back_at and brings back the previous card.
      const undone = unwrap(await undo(db, cur, at(1, 10, 10)))
      expect(undone.done).toBe(3)
      expect(undone.current?.id).toBe(seenIds[2])

      // Verify zero mutation to cards FSRS state and zero rows added to review_logs.
      const cardsAfter = await rows<Record<string, unknown>>(
        db,
        `SELECT id, state, stability, stability_fast, difficulty, due_at, reps, lapses, misses, leech_at, success_days, scheduled_days, last_review_at
         FROM cards ORDER BY id`,
      )
      expect(cardsAfter).toEqual(cardsBefore)
      expect((await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]?.n).toBe(reviewLogsBefore)

      const [activePractice] = await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM practice_logs WHERE rolled_back_at IS NULL')
      const [rolledPractice] = await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM practice_logs WHERE rolled_back_at IS NOT NULL')
      expect(activePractice?.n).toBe(3)
      expect(rolledPractice?.n).toBe(1)

      // Section-scoped cram (sectionIndex = 1 on fi.sentences.possession) filters to that section's linked items only.
      const secCram = unwrap(await service.startScopedSession(db, { collectionId: chapter!.id, practiceMode: 'cram', sectionIndex: 1 }, at(1, 11)))
      expect(secCram.sectionIndex).toBe(1)
      expect(secCram.remaining).toBeGreaterThan(0)
      expect(secCram.remaining).toBeLessThan(cram.remaining)

      // Preset shakiest and recent_lapses end-to-end after one scheduled Again lapse.
      const sched = unwrap(await service.startScopedSession(db, { collectionId: chapter!.id, practiceMode: 'scheduled', maxNew: 2 }, at(2, 10)))
      const lapsedId = sched.current!.id
      const afterLapse = await grade(db, sched, 1, at(2, 10, 1))
      await grade(db, afterLapse, 3, at(2, 10, 2))
      const shakyCram = unwrap(await service.startScopedSession(db, { collectionId: chapter!.id, practiceMode: 'cram', preset: 'shakiest' }, at(2, 11)))
      expect(shakyCram.remaining).toBeGreaterThanOrEqual(1)
      const lapseCram = unwrap(await service.startScopedSession(db, { collectionId: chapter!.id, practiceMode: 'cram', preset: 'recent_lapses' }, at(2, 12)))
      expect(lapseCram.current?.id).toBe(lapsedId)
    } finally {
      await db.close()
    }
  })

  it('R8.2.4 Quick Bury excludes cards until 04:00 study-day rollover without mutating FSRS, and Suspend overrides Bury', async () => {
    const db = await seeded(at(1, 10))
    const session = await start(db, at(1, 10))
    const target = session.current!
    const [before] = await rows<Record<string, unknown>>(
      db,
      `SELECT state, stability, stability_fast, difficulty, due_at, reps, lapses FROM cards WHERE id = '${target.id}'`,
    )
    const [logsBefore] = await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs')

    // Bury for 1 day on 2026-12-01 -> buried_until_day = '2026-12-02'.
    const buried = unwrap(await service.buryCard(db, { cardId: target.id, days: 1, siblings: true }, at(1, 10)))
    expect(buried.buriedUntilDay).toBe('2026-12-02')
    expect(buried.buriedCount).toBeGreaterThanOrEqual(1)

    // FSRS columns and review_logs are untouched.
    const [after] = await rows<Record<string, unknown>>(
      db,
      `SELECT state, stability, stability_fast, difficulty, due_at, reps, lapses FROM cards WHERE id = '${target.id}'`,
    )
    expect(after).toEqual(before)
    expect((await rows<{ n: number }>(db, 'SELECT count(*) AS n FROM review_logs'))[0]?.n).toBe(logsBefore?.n)

    // Still hidden at 03:59 on Dec 2 (still study day 2026-12-01).
    const beforeRollover = new Date(2026, 11, 2, 3, 59).getTime()
    expect(studyDayOf(beforeRollover)).toBe('2026-12-01')
    unwrap(await service.endSession(db, { sessionId: session.sessionId }, beforeRollover))
    const sLate = await start(db, beforeRollover)
    expect(sLate.current?.id).not.toBe(target.id)

    // Returns at 04:01 on Dec 2 (study day 2026-12-02).
    const afterRollover = new Date(2026, 11, 2, 4, 1).getTime()
    expect(studyDayOf(afterRollover)).toBe('2026-12-02')
    const sNextDay = await start(db, afterRollover)
    expect(sNextDay.current?.id).toBe(target.id)

    // Suspend overrides Bury: a suspended card stays excluded after buried_until_day passes.
    await db.client.execute({ sql: 'UPDATE cards SET suspended_at = ?, buried_until_day = ? WHERE id = ?', args: [afterRollover, '2026-12-02', target.id] })
    unwrap(await service.endSession(db, { sessionId: sNextDay.sessionId }, afterRollover + 1000))
    const sAfterSuspend = await start(db, afterRollover + DAY_MS)
    expect(sAfterSuspend.current?.id).not.toBe(target.id)
  })

  it('R8.2.5 exports/imports practice_logs & buried_until_day with safe epoch remapping, verifies snapshots, and blocks writes with 409 in Recovery Mode', async () => {
    const dirA = makeDir()
    const dirB = makeDir()
    const dbA = await openDatabase({ mode: 'test', dir: dirA, now: at(1), contentDir: join(dirA, 'none') })
    try {
      await loadStarter(dbA, at(1))
      const [col] = await rows<{ id: string }>(dbA, 'SELECT id FROM collections LIMIT 1')
      // Trigger a Memory-Only Reset in dbA so dbA is on epoch 2.
      await memoryOnlyReset(dbA, { keepSuspended: true }, at(2))
      const cram = unwrap(await service.startScopedSession(dbA, { collectionId: col!.id, practiceMode: 'cram', preset: 'all' }, at(2, 10)))
      await grade(dbA, cram, 3, at(2, 10, 1))
      const buriedCardId = cram.current!.id
      unwrap(await service.buryCard(dbA, { cardId: buriedCardId, days: 5, siblings: false }, at(2, 10, 2)))

      // Snapshot integrity check passes inside createSnapshot (VACUUM INTO + integrity + FK + FTS5 + SHA-256 + 0o444).
      const snap = await createSnapshot({ dir: dirA, dbFile: dbA.dbFile, profileId: dbA.profileId, snapshotClass: 'manual', reason: 'p82-check', now: at(2, 10, 5) })
      expect(snap.migrationCount).toBe(8)
      expect(snap.sha256).toMatch(/^[0-9a-f]{64}$/)

      // Export from dbA (epoch 2) and import into non-pristine dbB (on epoch 1 -> epoch_id must remap safely to dbB's epoch 1!).
      const jsonText = await exportJson(dbA)
      const dbB = await openDatabase({ mode: 'test', dir: dirB, now: at(2), contentDir: join(dirB, 'none') })
      try {
        await loadStarter(dbB, at(2))
        // Make dbB non-pristine (edited starter note on epoch 1) so import takes the onlyNew + epochsHere remapping path.
        await dbB.client.execute({
          sql: 'UPDATE notes SET edited_at = ? WHERE id = (SELECT id FROM notes LIMIT 1)',
          args: [at(2)],
        })
        const preview = await previewImport(dbB, { name: 'a.json', text: jsonText, columns: null, track: 'fi' }, at(2, 11))
        expect(preview.ok).toBe(true)
        if (preview.ok) {
          const applied = await runImport(dbB, { name: 'a.json', text: jsonText, columns: null, track: 'fi', deck: null, token: preview.data.token }, at(2, 11))
          expect(applied.ok).toBe(true)
        }
        const importedPractice = await rows<{ epoch_id: number; reason: string }>(dbB, 'SELECT epoch_id, reason FROM practice_logs')
        expect(importedPractice).toHaveLength(1)
        expect(importedPractice[0]).toEqual({ epoch_id: 1, reason: 'cram' })
        const [buriedRow] = await rows<{ buried_until_day: string | null }>(dbB, `SELECT buried_until_day FROM cards WHERE buried_until_day IS NOT NULL`)
        expect(buriedRow?.buried_until_day).toBe('2026-12-07')
      } finally {
        await dbB.close()
      }

      // Recovery Mode blocks startScopedSession and buryCard with HTTP 409 RECOVERY_MODE_READ_ONLY.
      const handle = await enterRecoveryPreview({
        dir: dirA,
        mode: 'test',
        liveDbFile: dbA.dbFile,
        profileId: dbA.profileId,
        snapshotId: snap.id,
      })
      setRecoveryHandle(handle)
      try {
        for (const call of [
          () => studyHandlers.startScopedSession({ data: { collectionId: col!.id, practiceMode: 'cram' } }),
          () => studyHandlers.buryCard({ data: { cardId: buriedCardId, days: 1, siblings: true } }),
        ]) {
          let caught: unknown
          try {
            await call()
          } catch (err) {
            caught = err
          }
          expect(caught).toBeInstanceOf(Response)
          expect((caught as Response).status).toBe(409)
          const body = (await (caught as Response).json()) as { error?: { code?: string } }
          expect(body.error?.code).toBe('RECOVERY_MODE_READ_ONLY')
        }
      } finally {
        setRecoveryHandle(null)
      }
    } finally {
      await dbA.close().catch(() => {})
    }
  })
})
