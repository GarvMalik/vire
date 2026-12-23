/** The fixture content loaded, both chapters started, and helpers for studying it over several days. */
import { expect } from 'vitest'
import { syncContent } from '~/db/content.server'
import * as library from '~/db/library-service.server'
import type { Db } from '~/db/open.server'
import * as service from '~/db/study-service.server'
import type { Grade } from '~/lib/shared/scheduling'
import type { SessionView } from '~/lib/shared/study'
import { fixture, writeContent, type Fixture } from './content-fixtures'
import { at, grade, openTest, unwrap } from './helpers'

export async function studying(content: Fixture = fixture()) {
  const folder = writeContent(content)
  const db = await openTest()
  await syncContent(db, at(1), folder)
  for (const title of ['Alpha', 'Beta'])
    unwrap(await library.startCollection(db, { id: await collectionId(db, title), started: true }, at(1)))
  return { db, folder, content }
}

export const collectionId = async (db: Db, title: string): Promise<string> =>
  unwrap(await library.listCollections(db, null, at(1))).find((c) => c.title === title)!.id

export const today = async (db: Db, day: number, hour = 9) => unwrap(await service.getToday(db, null, at(day, hour)))

/** Grades until nothing is left, and returns what was shown. */
export async function finish(db: Db, view: SessionView, day: number, value: Grade | ((v: SessionView) => Grade) = 3) {
  const shown = []
  for (let i = 0; view.current; i++) {
    expect(i).toBeLessThan(200)
    shown.push(view.current)
    view = await grade(db, view, typeof value === 'function' ? value(view) : value, at(day, 10, i))
  }
  return { shown, view }
}
