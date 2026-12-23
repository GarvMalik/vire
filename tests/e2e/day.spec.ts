/** The study day starts at 04:00 (Definitions, REQ-001, REQ-004, REQ-024), also on the two days a year when the clocks change. */
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { asked, createApp, DAY, expect, gradeSaved, openReview, prompt, query, reveal, start, test, type App } from './helpers'

const TZ = 'Europe/Helsinki'
const days = (app: App) => query<{ day: string }>(app.dir, 'SELECT study_day AS day FROM review_logs ORDER BY reviewed_at, id').map((r) => r.day)
/** Moves the server's clock to a moment. Moments only go forwards. */
const to = (app: App, iso: string) => app.later(new Date(iso).getTime() - app.now())

for (const [name, before, after, first, second] of [
  ['an ordinary night', '2027-02-10T03:59:00+02:00', '2027-02-10T04:01:00+02:00', '2027-02-09', '2027-02-10'],
  // 03:00 becomes 04:00, so 02:59 is a minute before the new day.
  ['the night the clocks go forward', '2027-03-28T02:59:00+02:00', '2027-03-28T04:01:00+03:00', '2027-03-27', '2027-03-28'],
  // 04:00 becomes 03:00: 03:30 comes twice and belongs to the old day both times.
  ['the night the clocks go back', '2027-10-31T03:30:00+02:00', '2027-10-31T04:01:00+02:00', '2027-10-30', '2027-10-31'],
] as const)
  test(`REQ-001 REQ-004 a session over 04:00 keeps its day, and the next one has the new day: ${name}`, async ({ browser }) => {
    const app = await createApp(undefined, undefined, { env: { TZ } })
    try {
      await to(app, before)
      const page = await (await browser.newContext({ timezoneId: TZ })).newPage()
      await openReview(page, app.url)
      await reveal(page)
      await gradeSaved(page, '3')
      await reveal(page)
      // The same session, a few minutes on.
      await to(app, after)
      await gradeSaved(page, '3')
      expect(days(app)).toEqual([first, first])
      // Undo reaches over the boundary.
      await page.keyboard.press('ControlOrMeta+z')
      await expect(page.getByText('Grade undone.')).toBeVisible()
      await reveal(page)
      await gradeSaved(page, '3')
      const left = Number(/\d+/.exec(await page.getByText(/^\d+ left/).innerText())?.[0])
      expect(left).toBeGreaterThan(0)
      // Hours later that session is closed, and the new one has the new day.
      await app.later(3 * 3_600_000)
      await openReview(page, app.url)
      await expect(prompt(page)).toBeVisible()
      await reveal(page)
      await gradeSaved(page, '3')
      expect(days(app).at(-1)).toBe(second)
      await page.goto(app.url)
      await expect(page.getByText(new RegExp(`${Number(second.slice(-2))} (February|March|October)`))).toBeVisible()
      await page.context().close()
    } finally {
      await app.remove()
    }
  })

/** Makes cards of so many items due since yesterday. Each was last seen a day longer ago than the one before it. */
function overdue(app: App, howMany: number) {
  const db = new DatabaseSync(join(app.dir, 'vire.db'))
  try {
    const ids = db.prepare("SELECT min(c.id) AS id FROM cards c JOIN notes n ON n.id = c.note_id WHERE n.track = 'fi' AND c.mode = 'flip' GROUP BY c.note_id ORDER BY 1 LIMIT ?").all(howMany) as { id: string }[]
    expect(ids).toHaveLength(howMany)
    const set = db.prepare(`UPDATE cards SET state = 2, schedule_status = 'review', stability = 20, stability_fast = 200, difficulty = 5, reps = 3, success_days = 3, first_rating = 3, scheduled_days = 9, due_at = ?, last_review_at = ? WHERE id = ?`)
    ids.forEach(({ id }, i) => set.run(app.now() - 1.5 * DAY, app.now() - (10 + i) * DAY, id))
    return ids.map(({ id }) => id)
  } finally {
    db.close()
  }
}

test('REQ-024 a backlog over two days of usual load holds new cards back, and the most forgotten card comes first', async ({ page, course }) => {
  // The first question asked of the database opens it and loads the content.
  expect((await fetch(`${course.url}/export/csv`)).ok).toBe(true)
  start(course)
  // Forty is still two days of the least load that is counted, twenty a day.
  overdue(course, 40)
  await page.goto(course.url)
  const held = page.getByText('New cards are held back until the backlog is smaller.')
  await expect(page.getByText('55 to review', { exact: false })).toBeVisible()
  await expect(held).toHaveCount(0)

  const ids = overdue(course, 41)
  await page.goto(course.url)
  await expect(page.getByText('41 to review', { exact: false })).toBeVisible()
  await expect(held).toBeVisible()
  await openReview(page, course.url)
  await expect(page.getByText(/^41 left/)).toBeVisible()
  expect((await asked(page, course)).id).toBe(ids.at(-1))
})
