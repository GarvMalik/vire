/** Journey (b), REQ-005: chapters in blocks first, then a drill that mixes them and does not say which is which. */
import type { Page } from '@playwright/test'
import { answer, asked, choices, clearTeach, DAY, expect, field, findAnywhere, gradeSaved, logs, openReview, prompt, query, reveal, start, test, type App, type Asked } from './helpers'

const ASPECT = 'What the object’s case says about the action'
const VERBS = 'Verbs that take the partitive'
const SET = 'Total or partitive'
const chapters = ['fi.object.aspect', 'fi.object.partitive-verbs']
/** Grade every card shown in the session with `key` ('3' Good or '4' Easy). */
async function gradeAll(page: Page, app: App, key: '1' | '2' | '3' | '4' = '4'): Promise<Asked[]> {
  const seen: Asked[] = []
  await clearTeach(page)
  while (await prompt(page).count()) {
    const card = await asked(page, app)
    seen.push(card)
    await reveal(page)
    await gradeSaved(page, key)
    await clearTeach(page)
    expect(seen.length).toBeLessThan(40)
  }
  return seen
}

/** How many of the same chapter stand in a row, in order. */
const runs = (cards: Asked[]) =>
  cards.reduce<{ chapter: string; n: number }[]>((out, { chapter }) => {
    const last = out.at(-1)
    if (last?.chapter === chapter) last.n++
    else out.push({ chapter, n: 1 })
    return out
  }, [])

test('REQ-005 blocks of one chapter, then a contrast drill that names no chapter before reveal', async ({ page, part }) => {
  test.setTimeout(60_000)
  const app = await part({ chapters })
  // More new cards a day than the two chapters hold, so that one day is enough.
  await page.goto(`${app.url}/settings`)
  await page.getByRole('textbox', { name: 'Finnish', exact: true }).fill('40')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  for (const title of [ASPECT, VERBS]) {
    await page.goto(`${app.url}/finnish`)
    await page.getByRole('listitem').getByRole('link', { name: title }).press('Enter')
    await page.getByRole('button', { name: 'Start this chapter' }).press('Enter')
    await expect(page.getByText('Its new cards come up in Today.')).toBeVisible()
  }
  await page.goto(app.url)
  await expect(page.getByText('19 to review')).toBeVisible()
  await expect(page.getByRole('link', { name: /contrast drill/ })).toHaveCount(0)

  await page.keyboard.press('Space')
  await clearTeach(page)
  await expect(prompt(page)).toBeVisible()
  // In an ordinary review the chapter is named from the start.
  await expect(page.getByText(`${VERBS} · `)).toBeVisible()
  const first = await gradeAll(page, app)
  expect(first).toHaveLength(19)
  expect(new Set(first.map((c) => c.note)).size).toBe(19)
  // Blocks of up to 8 from one chapter alone, the chapters taking turns.
  expect(runs(first)).toEqual([
    { chapter: VERBS, n: 8 },
    { chapter: ASPECT, n: 8 },
    { chapter: VERBS, n: 2 },
    { chapter: ASPECT, n: 1 },
  ])

  // First day alone does not settle cards (REQ-6201 requires two distinct study days).
  await page.goto(app.url)
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.getByText(/Nothing to review now|to review/)).toBeVisible()
  await expect(page.getByRole('link', { name: /contrast drill/ })).toHaveCount(0)

  // Advance to when the cold-start Easy cards (4d) are due, review a second study day to settle them, then advance a day.
  await app.later(4 * DAY)
  await openReview(page, app.url)
  await gradeAll(page, app, '3')
  await app.later(DAY)
  await page.goto(app.url)
  const drill = page.getByRole('link', { name: `Start contrast drill: ${SET}` })
  await drill.press('Enter')
  await expect(prompt(page)).toBeVisible()
  const before = logs(app.dir).length
  const mixed: Asked[] = []
  while (await prompt(page).count()) {
    const card = await asked(page, app)
    mixed.push(card)
    expect(await findAnywhere(page, [ASPECT, VERBS])).toEqual([])
    expect(await findAnywhere(page, card.options || card.text.includes(card.display) ? [] : [card.display])).toEqual([])
    await expect(page.getByText(/^Contrast drill · /)).toBeVisible()
    if (await field(page).count()) await page.keyboard.type(card.display)
    if (await field(page).count()) await page.keyboard.press('Enter')
    else if (await choices(page).count()) await page.keyboard.press(String((card.options ?? []).length))
    else await page.keyboard.press('Space')
    await expect(answer(page)).toBeVisible()
    expect(await findAnywhere(page, [ASPECT, VERBS])).toEqual([card.chapter])
    await gradeSaved(page, '3')
    expect(mixed.length).toBeLessThanOrEqual(20)
  }
  await expect(page.getByText('The drill is done.')).toBeVisible()
  expect(mixed).toHaveLength(19)
  expect(new Set(mixed.map((c) => c.note)).size).toBe(19)
  // Nine of one and ten of the other can be mixed perfectly.
  expect(Math.max(...runs(mixed).map((r) => r.n))).toBe(1)

  // The grades are ordinary reviews: logged with the drill's session, and they reschedule.
  expect(logs(app.dir)).toHaveLength(before + 19)
  const rows = query<{ n: number }>(app.dir, `SELECT count(*) AS n FROM review_logs l JOIN sessions s ON s.id = l.session_id JOIN cards c ON c.id = l.card_id WHERE s.confusion_set_id IS NOT NULL AND l.rating = 3 AND c.last_review_at = l.reviewed_at AND c.due_at > l.reviewed_at`)
  expect(rows[0]?.n).toBe(19)
})

test('REQ-005 REQ-002 undo in a drill hides the chapter again, and leaving comes back to the same drill', async ({ page, part }) => {
  test.setTimeout(60_000)
  const app = await part({ chapters })
  await page.goto(`${app.url}/settings`)
  await page.getByRole('textbox', { name: 'Finnish', exact: true }).fill('40')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  start(app)
  // Settled across two study days through the app itself (REQ-6201: Easy cap <= 10d, settled requires >= 2 study days).
  await openReview(page, app.url)
  await gradeAll(page, app)
  await app.later(11 * DAY)
  await openReview(page, app.url)
  await gradeAll(page, app, '3')
  await app.later(DAY)
  await page.goto(app.url)
  await page.getByRole('link', { name: `Start contrast drill: ${SET}` }).press('Enter')
  const one = await asked(page, app)
  await reveal(page)
  await gradeSaved(page, '3')
  const two = await asked(page, app)
  expect(two.id).not.toBe(one.id)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByText('Grade undone.')).toBeVisible()
  expect((await asked(page, app)).id).toBe(one.id)
  expect(await findAnywhere(page, [ASPECT, VERBS])).toEqual([])

  const left = await page.getByText(/^\d+ left/).innerText()
  await page.getByRole('link', { name: 'Leave review' }).press('Enter')
  await page.getByRole('link', { name: `Start contrast drill: ${SET}` }).press('Enter')
  await expect(page.getByText(/^\d+ left/)).toHaveText(left)
  expect((await asked(page, app)).id).toBe(one.id)
})
