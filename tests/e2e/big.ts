/** Fills an empty data folder with 10,000 cards and 100,000 reviews (REQ-023): `tsx tests/e2e/big.ts <data folder>`, with VIRE_MODE=test. */
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { openDatabase } from '../../src/db/open.server'

const [dir = ''] = process.argv.slice(2)
if (process.env.VIRE_MODE !== 'test' || !dir) throw new Error('Only for tests, and into a folder of their own.')
const now = Date.now()
const DAY = 86_400_000
const opened = await openDatabase({ mode: 'test', dir, contentDir: join(dir, 'no-content'), now })
await opened.close(now)

const db = new DatabaseSync(join(dir, 'vire.db'))
const many = (n: number) => `WITH RECURSIVE s(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM s WHERE i < ${n - 1})`
const id = (kind: number, i: string) => `printf('${kind}0000000-0000-4000-8000-%012d', ${i})`
const prompt = `iif(i % 2,
  json_object('lang', 'fi', 'instruction', 'Type the missing form', 'text', 'Kirja ' || i || ' on ___.', 'cue', 'pöytä', 'gloss', 'The book is on the table.'),
  json_object('lang', 'fi', 'instruction', 'What does this mean?', 'text', 'sana numero ' || i, 'cue', NULL, 'gloss', NULL))`
const answer = `iif(i % 2,
  json_object('lang', 'fi', 'display', 'pöydällä', 'accept', json('["pöydällä"]'), 'reject', json('[]'), 'lemma', 'pöytä', 'features', NULL, 'form', 'pöytä, adessive',
    'note', json('{"text":"The ending closes the syllable, so *t* weakens to *d*.","contrast":null}'),
    'examples', json('[{"standard":"Kirja on pöydällä.","spoken":"Kirja on pöydällä.","regional":null,"gloss":"The book is on the table."}]')),
  json_object('lang', 'en', 'display', 'word', 'accept', json('["word"]'), 'reject', json('[]'), 'lemma', NULL, 'features', NULL, 'form', NULL, 'note', NULL, 'examples', json('[]')))`
db.exec('BEGIN')
db.exec(`INSERT INTO collections (id, kind, track, title, position, origin, started_at) ${many(50)} SELECT ${id(1, 'i')}, 'chapter', 'fi', 'Chapter ' || i, i, 'user', 1 FROM s`)
db.exec(`INSERT INTO notes (id, track, kind, lemma, data, origin, source, licence, review_status, introduced_at) ${many(5000)}
  SELECT ${id(2, 'i')}, 'fi', 'word', 'sana' || i, '{"nuance":null,"spoken":null,"forms":[],"examples":[]}', 'user', 'test', 'own', 'reviewed', 1 FROM s`)
db.exec(`INSERT INTO collection_notes (collection_id, note_id, position) ${many(5000)} SELECT ${id(1, 'i % 50')}, ${id(2, 'i')}, i FROM s`)
db.exec(`INSERT INTO cards (id, note_id, mode, prompt, answer, state, schedule_status, stability, stability_fast, difficulty, due_at, last_review_at, reps, success_days, first_rating, scheduled_days)
  ${many(10_000)} SELECT ${id(3, 'i')}, ${id(2, 'i % 5000')}, iif(i % 2, 'typed', 'flip'), ${prompt}, ${answer},
    iif(i < 9000, 2, 0), iif(i < 9000, 'review', 'new'), iif(i < 9000, 20, 0), iif(i < 9000, 200, 0), iif(i < 9000, 5, 0),
    ${now} + iif(i % 9 = 0, -(i % 40 + 1) * 3600000, (i % 40 + 1) * ${DAY}), iif(i < 9000, ${now - 20 * DAY}, NULL), iif(i < 9000, 11, 0), iif(i < 9000, 5, 0), iif(i < 9000, 3, NULL), 20 FROM s`)
db.exec(`INSERT INTO review_logs (id, card_id, attempt_id, rating, state, schedule_status, stability, stability_fast, difficulty, due_at, reps, lapses, scheduled_days, learning_step, misses, reviewed_at, study_day, duration_ms, settings)
  ${many(100_000)} SELECT ${id(4, 'i')}, ${id(3, 'i % 9000')}, ${id(5, 'i')}, 3, 2, 'review', 5, 50, 5, 0, 1, 0, 1, 0, 0,
    ${now - DAY} - (i / 500) * ${DAY} + i % 500, date(${Math.floor((now - DAY) / 1000)} - (i / 500) * 86400, 'unixepoch'), 3000 + i % 5000, '{"desiredRetention":0.9,"maximumIntervalDays":365}' FROM s`)
db.exec('COMMIT')
db.close()
