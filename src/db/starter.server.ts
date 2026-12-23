/** The hand-written starter notes, for development and tests only. Running it twice adds nothing. */
import { STARTER_NOTES } from '../lib/shared/fixtures/starter'
import { createScheduler } from '../lib/srs/scheduler'
import type { Db } from './open.server'
import { addContent, type ContentNote } from './repo.server'
import { DEFAULT_SETTINGS } from '../lib/shared/scheduling'
import { sql } from 'drizzle-orm'
import { noteData } from './json.server'

/**
 * What development and tests start with while there is no supplied content: the starter notes, into an
 * empty database. Content is synced when the database opens, so a filled content folder leaves it not
 * empty. The real database gets nothing.
 */
export async function seedStarter(db: Db, now: number): Promise<number> {
  if (db.mode === 'live') return 0
  const [row] = await db.orm.all<{ count: number }>(sql`SELECT count(*) AS count FROM notes`)
  return row?.count ? 0 : loadStarter(db, now)
}

export async function loadStarter(db: Db, now: number): Promise<number> {
  if (db.mode === 'live') throw new Error('Starter notes are never loaded into the real database.')
  const titles = [...new Set(STARTER_NOTES.map((n) => n.collection))]
  const items: ContentNote[] = STARTER_NOTES.map((note, position) => ({
    contentKey: `starter.${note.key}`,
    track: note.track,
    kind: note.kind,
    lemma: note.lemma,
    data: { ...noteData(note.cards[0]?.prompt.gloss ?? null), text: note.cards.map((c) => `${c.prompt.text} ${c.answer.display}`).join(' ') },
    collection: {
      contentKey: `starter.collection.${note.collection}`,
      title: note.collection,
      position: titles.indexOf(note.collection),
    },
    position,
    source: 'Vire starter set',
    licence: 'own work',
    cards: note.cards,
  }))
  const scheduler = await createScheduler({ ...DEFAULT_SETTINGS, weights: null })
  return db.write(now, () => db.orm.transaction((tx) => addContent(tx, scheduler, items, now)))
}
