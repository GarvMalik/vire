/**
 * Fills an empty data folder with weeks of study, through the app's own services with the time passed
 * in: `tsx tests/e2e/lived.ts <folder> <content> <days> <title of a chapter or pack>...`
 * The learner is made up but always the same. A few cards are missed nearly every time.
 */
import { randomUUID } from 'node:crypto'
import { startCollection, listCollections } from '../../src/db/library-service.server'
import { openDatabase } from '../../src/db/open.server'
import { chooseCause, finishRemediation, gradeCard, saveSettings, startSession } from '../../src/db/study-service.server'
import type { Result } from '../../src/lib/shared/result'
import { DEFAULT_SETTINGS, type Grade } from '../../src/lib/shared/scheduling'

const DAY = 86_400_000
const [dir = '', contentDir = '', days = '30', ...titles] = process.argv.slice(2)
const begin = Date.now() - Number(days) * DAY

function data<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.data
}

let seed = 7
const chance = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647

const db = await openDatabase({ mode: 'test', dir, contentDir, now: begin })
data(await saveSettings(db, { ...DEFAULT_SETTINGS, newPerDay: { fi: 12, en: 6 } }, begin))
for (const c of data(await listCollections(db, null, begin))) if (titles.includes(c.title)) data(await startCollection(db, { id: c.id, started: true }, begin))

const stubborn = new Set<string>()
// The last day is left to study.
for (let day = 0; day < Number(days); day++) {
  let now = begin + day * DAY
  let view = data(await startSession(db, null, now))
  for (let n = 0; view.current && n < 150; n++) {
    const card = view.current
    now += 9000
    if (card.mode === 'typed' && stubborn.size < 3) stubborn.add(card.id)
    const missed = chance() < (stubborn.has(card.id) && card.stage !== 'new' ? 0.6 : 0.13)
    const grade: Grade = missed ? 1 : chance() < 0.12 ? 2 : chance() < 0.85 ? 3 : 4
    const attemptId = randomUUID()
    const wrong = card.prompt.options?.find((o) => o !== card.answer.display) ?? `${card.answer.display.slice(0, -1)}`
    view = data(await gradeCard(db, { sessionId: view.sessionId, attemptId, cardId: card.id, version: card.version, grade, durationMs: 9000, answerText: missed && card.mode !== 'flip' ? wrong || 'en tiedä' : null }, now))
    if (!missed) continue
    const slip = chance() < 0.2
    const after = data(await chooseCause(db, { sessionId: view.sessionId, attemptId, cause: slip ? 'slip' : 'gap', replacementId: randomUUID() }, now))
    view = after.session
    data(await finishRemediation(db, { attemptId: after.attemptId, retryText: null }, now, () => null))
  }
}
await db.close(Date.now())
