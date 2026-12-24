/** Fast keys, two windows, long and odd text. Tests named QA5 show defects that were open when they were written. */
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { answerWith, asked, drawer, expect, gotoReady, grades, logs, openReview, PICKED, prompt, query, reveal, start, test, undoButton, type Card } from './helpers'

const only = (mode: Card['mode']) => ({ find: (note: { cards: Card[] }) => note.cards.some((c) => c.mode === mode), cards: (c: Card) => c.mode === mode })

async function capture(page: Page, url: string) {
  await gotoReady(page, url)
  await page.keyboard.press('n')
  const panel = page.getByRole('dialog', { name: 'Capture' })
  const box = panel.getByRole('textbox', { name: 'Word, sentence, concept or link' })
  await expect(box).toBeFocused()
  return { panel, box, meaning: panel.getByRole('textbox', { name: 'Meaning', exact: true }) }
}

test('REQ-001 QA5-02 a second press of a grade does not answer the card that follows', async ({ page, part }) => {
  const app = await part({ items: [only('flip'), only('decide')] })
  start(app, PICKED)
  await openReview(page, app.url)
  expect((await asked(page, app)).mode).toBe('flip')
  await reveal(page)
  await page.keyboard.press('3')
  // The next card is there, as it is after 15 ms, and the finger comes down once more.
  await expect(page.getByRole('list', { name: 'Choices' })).toBeVisible()
  await page.keyboard.press('3')
  await expect(undoButton(page)).toBeVisible()
  // Long enough for a second grade to be saved, if one is on its way.
  await page.waitForTimeout(500)
  expect(logs(app.dir).map((l) => l.rating)).toEqual([3])
  await expect(drawer(page)).toHaveCount(0)
  await expect(grades(page)).toHaveCount(0)
})

test('REQ-009 QA5-01 a word that is corrected to English is saved as English', async ({ page, app }) => {
  const { panel, box, meaning } = await capture(page, app.url)
  await box.fill('vain')
  await page.keyboard.press('Enter')
  const kind = panel.getByRole('combobox', { name: 'Recognised as' })
  await expect(kind).toHaveValue('fi-word')
  await kind.selectOption('en-item')
  await expect(kind).toHaveValue('en-item')
  await expect(panel.getByRole('status')).toBeEmpty()
  await meaning.fill('too proud of one’s looks')
  await panel.getByRole('button', { name: 'Add 2 cards' }).click()
  await expect(panel.getByRole('status')).toContainText('Added 2 cards')
  expect(query<{ track: string }>(app.dir, "SELECT track FROM notes WHERE lemma = 'vain'").map((n) => n.track)).toEqual(['en'])
})

test('REQ-009 QA5-03 taking up an open capture does not throw away what was just typed', async ({ page, browser, app }) => {
  const elsewhere = await (await browser.newContext()).newPage()
  const first = await capture(elsewhere, app.url)
  await first.box.fill('sarvikuono')
  await elsewhere.keyboard.press('Enter')
  await expect(first.meaning).toBeVisible()
  await elsewhere.context().close()

  const { panel, box } = await capture(page, app.url)
  await box.fill('a sentence that I typed and have not looked up')
  await panel.getByRole('button', { name: /^Take up/ }).click()
  // Kept in the field, or offered as another open one, or asked about: anything but gone.
  await expect(panel.getByRole('textbox', { name: 'Word, sentence, concept or link' })).toBeVisible()
  const there = (await box.inputValue()) + (await panel.innerText())
  expect(there).toContain('a sentence that I typed')
})

test('REQ-009 QA5-04 a text that is too long is not cut without a word', async ({ page, app }) => {
  const { panel, box } = await capture(page, app.url)
  const long = 'Tämä on pitkä lause. '.repeat(1000).slice(0, 20_000)
  await page.evaluate((text) => document.execCommand('insertText', false, text), long)
  await expect(box).not.toHaveValue('')
  if ((await box.inputValue()).length < long.length) await expect(panel.getByText(/too long|at most|5,?000/i)).toBeVisible()
})

for (const [width, height] of [[1440, 900], [390, 844]] as const)
  test(`REQ-025 QA5-05 after "Look it up" the panel’s title and its Close button are in sight, at ${width}px`, async ({ page, app }) => {
    await page.setViewportSize({ width, height })
    const { panel, box, meaning } = await capture(page, app.url)
    await box.fill('sarvikuono')
    await page.keyboard.press('Enter')
    await expect(meaning).toBeVisible()
    await expect(panel.getByRole('heading', { name: 'Capture', level: 2 })).toBeInViewport({ ratio: 1 })
    await expect(panel.getByRole('button', { name: 'Close', exact: true })).toBeInViewport({ ratio: 1 })
  })

test('REQ-009 REQ-010 letters typed as two characters are the same letters: capture, search and answers', async ({ page, course }) => {
  const { panel, box, meaning } = await capture(page, course.url)
  await box.fill('pöytäliina'.normalize('NFD'))
  await page.keyboard.press('Enter')
  await meaning.fill('tablecloth')
  // Only the typed card: its sibling would hold it back until tomorrow (REQ-004).
  await panel.getByRole('checkbox', { name: 'See the word, recall the meaning' }).uncheck()
  await panel.getByRole('button', { name: 'Add 1 card' }).click()
  await expect(panel.getByRole('status')).toContainText('Added 1 card')
  expect(query(course.dir, "SELECT lemma FROM notes WHERE lemma = 'pöytäliina'")).toHaveLength(1)

  await page.goto(`${course.url}/words?tab=all`)
  await page.getByRole('searchbox', { name: 'Search' }).fill('pöytäl'.normalize('NFD'))
  await expect(page.locator('#content').getByRole('link', { name: /pöytäliina/ })).toBeVisible()

  await openReview(page, course.url)
  await answerWith(page, 'pöytäliina'.normalize('NFD'))
  await expect(grades(page)).toBeVisible()
  await expect(drawer(page)).toHaveCount(0)
})

test('REQ-007 back and forward with the drawer open keep the Again, once, and leave nothing hanging', async ({ page, part }) => {
  const app = await part({ items: [only('typed'), only('flip')] })
  start(app, PICKED)
  await gotoReady(page, app.url)
  await expect(page.getByText(/to review, about/)).toBeVisible()
  await page.keyboard.press('Space')
  await answerWith(page, 'kissa')
  await expect(drawer(page)).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  for (let i = 0; i < 4; i++) {
    await page.goForward()
    await page.goBack()
  }
  await page.goForward()
  await expect(prompt(page)).toBeVisible()
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([[1, 0]])
})

test('REQ-002 REQ-007 a drawer whose card was graded in another window says so and changes nothing', async ({ page, context, part }) => {
  const app = await part({ items: [only('typed')] })
  start(app, PICKED)
  const other = await context.newPage()
  await openReview(page, app.url)
  await answerWith(page, 'kissa')
  await expect(drawer(page)).toBeVisible()
  await openReview(other, app.url)
  await reveal(other)
  await other.keyboard.press('4')
  await expect(undoButton(other)).toBeVisible()
  const saved = logs(app.dir)
  await page.bringToFront()
  await drawer(page).getByRole('button', { name: 'A slip, I know this' }).click()
  await expect(page.getByText(/changed since it was shown/)).toBeVisible()
  expect(logs(app.dir)).toEqual(saved)
})

test('REQ-001 a card that is taken away while it is on screen is not graded, and the screen says so', async ({ page, part }) => {
  const app = await part({ items: [only('flip'), only('flip')] })
  start(app, PICKED)
  await openReview(page, app.url)
  const { id } = await asked(page, app)
  await reveal(page)
  const db = new DatabaseSync(join(app.dir, 'vire.db'))
  db.prepare('UPDATE cards SET suspended_at = ? WHERE id = ?').run(app.now(), id)
  db.close()
  await page.keyboard.press('3')
  await expect(page.getByText(/no longer there/)).toBeVisible()
  expect(logs(app.dir)).toEqual([])
  await expect(prompt(page)).toBeVisible()
  expect((await asked(page, app)).id).not.toBe(id)
})
