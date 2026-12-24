/** Faults found in the review of Phases 8.2 to 8.4, each with the case that showed it. */
import { resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import * as service from '~/db/study-service.server'
import { exportAs, previewImport } from '~/db/transfer-service.server'
import { buildQueue, nextWaveTeach, type QueueCard, type WaveCardMeta } from '~/lib/srs/queue'
import { planExamReadiness } from '~/lib/srs/exam-planner'
import { studyDayOf } from '~/lib/shared/day'
import { at, cleanUp, grade, NO_CONTENT, openTest, rows, tempDir, unwrap } from './helpers'

afterAll(cleanUp)

async function course(): Promise<Db> {
  process.env.VIRE_CONTENT_DIR = resolve('src/content')
  try {
    return await openTest(tempDir(), at(1))
  } finally {
    process.env.VIRE_CONTENT_DIR = NO_CONTENT
  }
}

async function drill(db: Db) {
  const [chapter] = await rows<{ id: string }>(db, "SELECT id FROM collections WHERE content_key = 'fi.sentences.possession'")
  const view = unwrap(await service.startScopedSession(db, { collectionId: chapter!.id, practiceMode: 'cram', preset: 'all' }, at(1)))
  const [session] = await rows<{ queue: string }>(db, `SELECT queue FROM sessions WHERE id = '${view.sessionId}'`)
  return { view, queue: JSON.parse(session!.queue) as string[] }
}

describe('REQ-036 practice that leaves the schedule alone', () => {
  it('REQ-036 a drill does not show a graded card again because an earlier one was suspended', async () => {
    const db = await course()
    const { view, queue } = await drill(db)
    await rows(db, `UPDATE cards SET suspended_at = ${at(1)} WHERE id = '${queue[0]}'`)
    let now = unwrap(await service.getSession(db, { sessionId: view.sessionId }, at(1)))
    const seen: string[] = []
    for (let i = 1; i <= 4; i++) {
      seen.push(now.current!.id)
      now = await grade(db, now, 3, at(1, 10, i))
    }
    expect(seen).toEqual(queue.slice(1, 5))
    // Undo goes back to the card that was graded last.
    const undone = unwrap(await service.undoGrade(db, { sessionId: now.sessionId, attemptId: now.lastAttemptId! }, at(1, 10, 6)))
    expect(undone.current?.id).toBe(queue[4])
    expect((await grade(db, undone, 3, at(1, 10, 7))).current?.id).toBe(queue[5])
  })

  it('REQ-036 a listening card that cannot be played leaves the drill, and stays in the day', async () => {
    const db = await course()
    const { view, queue } = await drill(db)
    const next = unwrap(await service.swapCard(db, { sessionId: view.sessionId, cardId: queue[0]! }, at(1)))
    expect(next.current?.id).toBe(queue[1])
    expect(next.remaining).toBe(queue.length - 1)
    expect(unwrap(await service.swapCard(db, { sessionId: view.sessionId, cardId: queue[0]! }, at(1))).remaining).toBe(queue.length - 1)
    expect(await rows(db, "SELECT 1 FROM sessions WHERE queue LIKE '%!%'")).toEqual([])
  })

  it('REQ-036 the audio drill says only what makes sense without looking', async () => {
    const db = await course()
    let items = 0
    for (const c of unwrap(await library.listCollections(db, null, at(1)))) {
      if (c.kind !== 'chapter' && c.kind !== 'deck') continue
      for (const item of unwrap(await service.getAudioDrill(db, { collectionId: c.id }, at(1))).items) {
        items++
        const [card] = await rows<{ mode: string; prompt: string }>(db, `SELECT mode, prompt FROM cards WHERE id = '${item.cardId}'`)
        expect(item.promptText + item.answerText).not.toMatch(/\*|_/)
        if (card!.mode === 'listen' || card!.mode === 'decide') expect(item.promptText).not.toBe((JSON.parse(card!.prompt) as { text: string }).text)
      }
    }
    expect(items).toBeGreaterThan(2000)
  }, 60_000)
})

describe('REQ-037 new items are taught before they are asked', () => {
  const now = at(10)
  const day = studyDayOf(now)
  const card = (id: string, track: 'fi' | 'en', col: number, pos: number, fresh: boolean): QueueCard => ({
    id, noteId: `n-${id}`, track, stage: fresh ? 'new' : 'settled', state: fresh ? 0 : 2, reps: fresh ? 0 : 4, dueAt: now - 1000,
    retrievability: fresh ? 0 : 0.5 + pos / 1000, collectionId: `col-${col}`, collectionPosition: col, notePosition: pos, introducedAt: fresh ? null : 1,
  })

  it('REQ-037 keeps each language together, and never asks an item before its wave is taught', () => {
    let seed = 11
    const pick = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n
    for (let round = 0; round < 300; round++) {
      const cards: QueueCard[] = []
      const fresh = { fi: pick(16), en: pick(12) }
      for (const track of ['fi', 'en'] as const) {
        const base = track === 'fi' ? 1 : 50
        for (let i = 0; i < fresh[track]; i++) cards.push(card(`${track}-new-${i}`, track, base + (i % (1 + pick(3))), i, true))
        for (let i = 0, n = pick(40); i < n; i++) cards.push(card(`${track}-due-${i}`, track, base + 10 + (i % 5), i, false))
      }
      const { ids } = buildQueue({ cards, gradedToday: [], newPerDay: fresh, newIntroducedToday: { fi: 0, en: 0 }, usualDailyLoad: 500, now, studyDay: day, introduceBeforeTest: true })
      expect([...ids].sort()).toEqual(cards.map((c) => c.id).sort())

      const byId = new Map(cards.map((c) => [c.id, c]))
      let turns = 1
      for (let i = 1; i < ids.length; i++) if (byId.get(ids[i]!)!.track !== byId.get(ids[i - 1]!)!.track) turns++
      // Once cards of both kinds are few, short turns are all there is. Never one card each, back and forth.
      expect(turns).toBeLessThanOrEqual(2 + 2 * Math.ceil(ids.length / 5))

      const meta = new Map<string, WaveCardMeta>(cards.map((c) => [c.id, { id: c.id, state: c.state, reps: c.reps ?? 0, introducedAt: c.introducedAt ?? null, firstReviewedInSession: false, collectionPosition: c.collectionPosition, tier: null, notePosition: c.notePosition }]))
      const live = new Set(ids)
      for (const id of ids) {
        for (let taught = 0; ; taught++) {
          const step = nextWaveTeach({ sessionQueue: ids, liveIds: live, meta, sessionStartedAt: now })
          if (!step) break
          expect(taught).toBeLessThan(4)
          meta.set(step.cardId, { ...meta.get(step.cardId)!, introducedAt: now })
        }
        expect(meta.get(id)!.introducedAt, `round ${round}, ${id}`).not.toBeNull()
        live.delete(id)
        const m = meta.get(id)!
        if (m.state === 0) meta.set(id, { ...m, state: 1, reps: 1, firstReviewedInSession: true })
      }
    }
  })
})

describe('Other faults of the same review', () => {
  it('REQ-014 an export of the whole course can be read back without a problem', async () => {
    const db = await course()
    let text = ''
    for await (const chunk of exportAs(db, 'json')) text += chunk
    const preview = unwrap(await previewImport(await openTest(), { name: 'course.json', text, columns: null, track: 'fi' }, at(2)))
    expect(preview.problems).toEqual([])
  }, 60_000)

  it('REQ-038 an exam plan ends with its day', () => {
    const plan = { date: '2026-12-10', scope: 'started' as const, label: 'YKI' }
    expect(planExamReadiness(plan, [], null, at(10, 20))?.daysRemaining).toBe(0)
    expect(planExamReadiness(plan, [], null, at(11, 10))).toBeNull()
  })
})
