/** What the Phase 4 audit found (docs/qa-report.md). Each test fails for as long as its finding is open. */
import type { Page } from '@playwright/test'
import { answerWith, asked, choices, drawer, drawerField, expect, field, gotoReady, openReview, PICKED, query, start, test, type Card } from './helpers'

const only = (mode: Card['mode']) => ({ find: (n: { cards: Card[] }) => n.cards.some((c) => c.mode === mode), cards: (c: Card) => c.mode === mode })
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }

async function capture(page: Page, url: string, text: string) {
  await gotoReady(page, url)
  await page.keyboard.press('n')
  const panel = page.getByRole('dialog', { name: 'Capture' })
  const box = panel.getByRole('textbox', { name: 'Word, sentence, concept or link' })
  await box.fill(text)
  await box.press('Enter')
  await expect(panel.getByRole('textbox', { name: 'Word, phrase or title' })).toBeVisible()
  return { panel, box }
}

test('REQ-009 QA4-01 a corrected capture is the one that is saved', async ({ page, app }) => {
  const { panel, box } = await capture(page, app.url, 'sarvikuno')
  await box.fill('sarvikuono')
  const answered = page.waitForResponse((r) => r.url().includes('/_serverFn/'))
  await box.press('Enter')
  await answered
  await expect(panel.getByRole('button', { name: /^Add \d cards?$/ })).toBeVisible()
  await panel.getByRole('textbox', { name: 'Meaning', exact: true }).fill('rhinoceros')
  await panel.getByRole('button', { name: /^Add \d cards?$/ }).click()
  await expect(panel.getByText(/^Added \d cards?/)).toBeVisible()
  expect(query<{ lemma: string }>(app.dir, "SELECT lemma FROM notes WHERE lemma LIKE 'sarviku%'").map((n) => n.lemma)).toEqual(['sarvikuono'])
})

for (const key of ['1', '2'])
  test(`REQ-007 QA4-02 a second press of ${key} on the cause does not answer the card`, async ({ page, part }) => {
    const app = await part({ items: [only('decide')] })
    start(app, PICKED)
    await openReview(page, app.url)
    const { display } = await asked(page, app)
    await choices(page).getByRole('button').filter({ hasNotText: display }).first().click()
    await expect(drawer(page)).toBeVisible()
    await expect(async () => {
      await page.keyboard.press(key)
      await expect(drawer(page).getByText(/^Noted/)).toBeVisible({ timeout: 50 })
    }).toPass()
    await page.keyboard.press(key)
    await expect(drawer(page).getByText('That differs from the expected answer')).toHaveCount(0)
    await expect(drawer(page)).toBeVisible()
  })

test('REQ-008 QA4-03 a second press of the digit types nothing into the wizard’s form', async ({ page, lived }) => {
  await page.goto(`${lived.url}/leeches`)
  await expect(page.getByRole('list', { name: 'What to do with it' })).toBeVisible()
  await page.keyboard.press('3')
  const example = page.locator('main textarea').first()
  await expect(example).toBeFocused()
  await page.keyboard.press('3')
  await expect(example).toHaveValue('')
})

test('REQ-025 QA4-05 rows with buttons stack on a phone in the capture panel too', async ({ browser, app }) => {
  // Every browser of its own, so that the text stays open for the next one.
  const first = await (await browser.newContext()).newPage()
  await capture(first, app.url, 'sarvikuono')
  const page = await (await browser.newContext(phone)).newPage()
  await page.goto(app.url)
  await page.getByRole('button', { name: 'Capture' }).tap()
  const row = page.getByRole('region', { name: 'Open captures' }).getByRole('listitem')
  const [title, button] = [await row.getByText('sarvikuono', { exact: true }).first().boundingBox(), await row.getByRole('button').first().boundingBox()]
  if (!title || !button) throw new Error('The row is not drawn.')
  expect(button.y).toBeGreaterThanOrEqual(title.y + title.height)
  await first.context().close()
  await page.context().close()
})

test('REQ-007 REQ-017 QA4-06 on a phone the field for the second try is in view with its outline and button', async ({ browser, part }) => {
  const app = await part({ items: [only('typed')] })
  start(app, PICKED)
  const page = await (await browser.newContext(phone)).newPage()
  await openReview(page, app.url)
  await expect(field(page)).toBeVisible()
  await answerWith(page, 'kissa')
  await expect(drawer(page)).toBeVisible()
  await drawer(page).getByRole('button', { name: 'I’m unsure of the rule' }).tap()
  await expect(drawerField(page)).toBeFocused()
  await expect(drawer(page).getByRole('button', { name: /^Check/ })).toBeInViewport({ ratio: 1 })
  await page.context().close()
})
