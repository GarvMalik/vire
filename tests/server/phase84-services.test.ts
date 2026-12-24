import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Result } from '~/lib/shared/result'
import { DEFAULT_SETTINGS } from '~/lib/shared/scheduling'
import * as capture from '~/server/capture-handlers.server'
import { closeDb, studyDb } from '~/server/db.server'
import * as library from '~/server/library-handlers.server'
import * as memory from '~/server/memory-handlers.server'
import * as study from '~/server/study-handlers.server'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-p84-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
  vi.stubEnv('VIRE_CONTENT_DIR', dir)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
  await closeDb()
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const unwrap = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  return result.data
}

describe('Phase 8.4 server services', () => {
  it('R8.4.1 & R8.4.4 computes retention workload table and optional exam readiness projection', async () => {
    const table = unwrap(await memory.getRetentionTable())
    expect(table.rows.map((r) => r.retention)).toEqual([0.85, 0.9, 0.93, 0.95])
    expect(table.medianSeconds).toBeGreaterThan(0)

    const futureDate = '2027-06-15'
    unwrap(
      await study.saveSettings({
        data: {
          ...DEFAULT_SETTINGS,
          examPlan: { date: futureDate, scope: 'started', label: 'Suomi 3' },
        },
      }),
    )
    const stats = unwrap(await memory.getMemoryStats())
    expect(stats.examReadiness).not.toBeNull()
    expect(stats.examReadiness?.label).toBe('Suomi 3')
    expect(stats.examReadiness?.date).toBe(futureDate)
    expect(stats.examReadiness?.unstartedCount).toBeGreaterThan(0)
    expect(stats.examReadiness?.dailyNewPace).toBeGreaterThan(0)
  })

  it('R8.4.2 reports semi-leech count (misses >= 4, leech_at IS NULL) and enriched leech metadata', async () => {
    const db = unwrap(await studyDb())
    const cards = await db.orm.all<{ id: string }>(sql`SELECT id FROM cards LIMIT 2`)
    expect(cards.length).toBeGreaterThanOrEqual(2)
    // Mark first card as semi-leech (4 misses, not flagged) and second as active leech.
    await db.orm.run(sql`UPDATE cards SET misses = 4, leech_at = NULL WHERE id = ${cards[0]!.id}`)
    await db.orm.run(sql`UPDATE cards SET misses = 6, leech_at = ${Date.now()} WHERE id = ${cards[1]!.id}`)

    const semi = unwrap(await memory.getSemiLeechCount())
    expect(semi.count).toBe(1)

    const leeches = unwrap(await memory.listLeeches())
    expect(leeches).toHaveLength(1)
    expect(leeches[0]!.cardId).toBe(cards[1]!.id)
    expect(leeches[0]!.collectionId).toBeTruthy()
  })

  it('R8.4.3 saves 2-second inbox captures offline with Voikko BASEFORM/CLASS/SIJAMUOTO pre-fill', async () => {
    const saved = unwrap(
      await capture.recognise({
        data: { text: 'taloissa', kind: null, id: null, inbox: true, source: 'Suomi 3 ch 2' },
      }),
    )
    expect(saved.kind).toBe('fi-word')
    expect(saved.status).toBe('recognised')
    expect(saved.source).toBe('Suomi 3 ch 2')
    expect(saved.analysis?.lemma).toBe('talo')
    expect(saved.analysis?.pos).toBe('noun')
    expect(saved.analysis?.form).toContain('inessive')

    const inbox = unwrap(await capture.listOpen())
    expect(inbox.some((c) => c.id === saved.id && c.text === 'taloissa')).toBe(true)
  })

  it('R8.4.5 loads hands-free audio drill items and logs listens strictly to practice_logs without touching FSRS state', async () => {
    const collections = unwrap(await library.listCollections())
    const col = collections[0]
    expect(col).toBeDefined()

    const drill = unwrap(await study.getAudioDrill({ data: { collectionId: col!.id } }))
    expect(drill.items.length).toBeGreaterThan(0)
    const first = drill.items[0]!

    const db = unwrap(await studyDb())
    const beforeCard = await db.orm.get<{ state: number; reps: number; stability: number; due_at: number }>(
      sql`SELECT state, reps, stability, due_at FROM cards WHERE id = ${first.cardId}`,
    )

    const attemptId = randomUUID()
    unwrap(
      await study.logAudioDrill({
        data: { attemptId, cardId: first.cardId, collectionId: col!.id, durationMs: 6500 },
      }),
    )
    // Idempotent retry with same attemptId writes only once.
    unwrap(
      await study.logAudioDrill({
        data: { attemptId, cardId: first.cardId, collectionId: col!.id, durationMs: 6500 },
      }),
    )

    const afterCard = await db.orm.get<{ state: number; reps: number; stability: number; due_at: number }>(
      sql`SELECT state, reps, stability, due_at FROM cards WHERE id = ${first.cardId}`,
    )
    expect(afterCard).toEqual(beforeCard)

    const reviewCount = await db.orm.get<{ n: number }>(sql`SELECT count(*) AS n FROM review_logs`)
    expect(reviewCount?.n).toBe(0)

    const practiceRow = await db.orm.get<{ n: number; reason: string }>(
      sql`SELECT count(*) AS n, max(reason) AS reason FROM practice_logs WHERE card_id = ${first.cardId}`,
    )
    expect(practiceRow).toEqual({ n: 1, reason: 'audio_drill' })
  })
})
