/** The fixes to QA5-01 to 15, and what they might have broken. The tests for QA5-16 and 17 failed when they were written. */
import type { Page } from '@playwright/test'
import { answerWith, asked, choices, drawer, expect, gotoReady, logs, openReview, PICKED, query, start, test, type App, type Card } from './helpers'

const only = (mode: Card['mode']) => ({ find: (note: { cards: Card[] }) => note.cards.some((c) => c.mode === mode), cards: (c: Card) => c.mode === mode })
const panel = (page: Page) => page.getByRole('dialog', { name: 'Capture' })
const box = (page: Page) => panel(page).getByRole('textbox', { name: 'Word, sentence, concept or link' })
const meaning = (page: Page) => panel(page).getByRole('textbox', { name: 'Meaning', exact: true })

async function lookUp(page: Page, app: App, text: string) {
  await gotoReady(page, app.url)
  await page.keyboard.press('n')
  await box(page).fill(text)
  await page.keyboard.press('Enter')
  await expect(meaning(page)).toBeVisible()
}
/** The server does its work at once, and its answer to the request that holds `mark` arrives when `arrive` is called. */
async function late(page: Page, mark: string) {
  let arrive = () => {}
  let sent = false
  const wait = new Promise<void>((done) => (arrive = done))
  await page.route(/_serverFn/, async (route) => {
    if (sent || !(route.request().postData() ?? '').includes(mark)) return route.continue()
    const response = await route.fetch()
    sent = true
    await wait
    await route.fulfill({ response })
  })
  return { arrive, sent: () => expect.poll(() => sent).toBe(true) }
}
const textSize = async (page: Page, px: number) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.enable')
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: px } })
}

test('REQ-001 REQ-007 QA5-16 a second press of the right choice in the drawer does not answer the card that follows', async ({ page, part }) => {
  // Choices are shuffled, so the second press may be right or wrong on the next card. It should be neither.
  // The first card has the fewest choices, so that each of its digits means something on the second.
  const choice = (test: (n: number) => boolean) => {
    const cards = (c: Card) => c.mode === 'decide' && test(c.prompt.options?.length ?? 0)
    return { find: (note: { cards: Card[] }) => note.cards.some(cards), cards }
  }
  const app = await part({ items: [choice((n) => n === 2), choice((n) => n > 2)] })
  start(app, PICKED)
  await openReview(page, app.url)
  const { display, options } = await asked(page, app)
  await choices(page).getByText(options?.find((o) => o !== display) ?? '', { exact: true }).click()
  await drawer(page).getByRole('button', { name: 'I’m unsure of the rule' }).click()
  const right = drawer(page).getByRole('list').getByRole('button').filter({ has: page.getByText(display, { exact: true }) })
  const key = /\d/.exec(await right.innerText())?.[0] ?? ''
  // The digits of the drawer rest for 600 ms after it opens.
  await page.waitForTimeout(700)
  await page.keyboard.press(key)
  await expect(drawer(page)).toHaveCount(0)
  await expect(choices(page)).toBeVisible()
  await page.keyboard.press(key)
  await page.waitForTimeout(500)
  expect(logs(app.dir).map((l) => l.rating)).toEqual([1])
  await expect(choices(page)).toBeVisible()
})

test('REQ-009 QA5-17 after Discard during a change of kind, another text can be looked up', async ({ page, app }) => {
  await lookUp(page, app, 'vain')
  const answer = await late(page, 'en-item')
  await panel(page).getByRole('combobox', { name: 'Recognised as' }).selectOption('en-item')
  await answer.sent()
  await panel(page).getByRole('button', { name: 'Discard' }).click()
  await expect.poll(() => query<{ status: string }>(app.dir, 'SELECT status FROM captures')[0]?.status).toBe('discarded')
  answer.arrive()
  await expect(panel(page).getByRole('status')).toBeEmpty()
  await box(page).fill('sarvikuono')
  await page.keyboard.press('Enter')
  await expect(meaning(page)).toBeVisible()
})

test('REQ-009 what is typed while cards are being saved stays, and a discard that fails gives everything back', async ({ page, app }) => {
  await lookUp(page, app, 'sarvikuono')
  await meaning(page).fill('rhinoceros')
  await page.route(/_serverFn/, (route) => route.abort())
  await panel(page).getByRole('button', { name: 'Discard' }).click()
  await expect(panel(page).getByText(/Couldn.t reach Vire/)).toBeVisible()
  await expect(box(page)).toHaveValue('sarvikuono')
  await expect(meaning(page)).toHaveValue('rhinoceros')
  await page.unroute(/_serverFn/)

  const answer = await late(page, 'rhinoceros')
  await panel(page).getByRole('button', { name: 'Add 2 cards' }).click()
  await answer.sent()
  await box(page).fill('norsu')
  answer.arrive()
  await expect(panel(page).getByRole('status')).toContainText('Added 2 cards')
  await panel(page).getByRole('button', { name: 'Capture something else' }).click()
  await expect(box(page)).toHaveValue('norsu')
})

test('REQ-009 QA5-23 Discard waits while cards are being saved, and works again when the save has failed', async ({ page, app }) => {
  await lookUp(page, app, 'sarvikuono')
  await meaning(page).fill('rhinoceros')
  let fail = () => {}
  let sent = false
  const wait = new Promise<void>((done) => (fail = done))
  await page.route(/_serverFn/, async (route) => {
    if (!(route.request().postData() ?? '').includes('rhinoceros')) return route.continue()
    sent = true
    await wait
    await route.abort()
  })
  const discard = panel(page).getByRole('button', { name: 'Discard' })
  const statuses = () => query<{ status: string }>(app.dir, 'SELECT status FROM captures').map((c) => c.status)
  await panel(page).getByRole('button', { name: 'Add 2 cards' }).press('Enter')
  await expect.poll(() => sent).toBe(true)
  await expect(discard).toHaveAttribute('aria-disabled', 'true')
  await discard.press('Enter')
  await expect(meaning(page)).toHaveValue('rhinoceros')
  fail()
  await expect(panel(page).getByText(/Your text is kept/)).toBeVisible()
  await expect(meaning(page)).toHaveValue('rhinoceros')
  expect(statuses()).toEqual(['pending'])
  await discard.press('Enter')
  await expect(box(page)).toHaveValue('')
  await expect(panel(page).getByText(/Your text is kept/)).toHaveCount(0)
  await expect.poll(statuses).toEqual(['discarded'])
})

for (const [width, height, size] of [[1440, 900, 16], [720, 450, 16], [390, 844, 32], [320, 256, 16]] as const)
  test(`REQ-025 QA5-05 no field of a long panel stops under its title, at ${width} by ${height} with ${size}px text`, async ({ page, app }) => {
    await page.setViewportSize({ width, height })
    await textSize(page, size)
    await lookUp(page, app, 'sarvikuono')
    const hidden: string[] = []
    let stops = 0
    for (const key of ['Tab', 'Shift+Tab'])
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press(key)
        const at = await page.evaluate(() => {
          const dialog = document.querySelector('dialog[open]')
          const top = dialog?.querySelector('h2')?.parentElement
          const e = document.activeElement
          if (!dialog || !top || !e || e === dialog || !dialog.contains(e) || top.contains(e)) return null
          const under = top.getBoundingClientRect().bottom
          const { top: from, bottom: to } = e.getBoundingClientRect()
          return { name: e.id || (e.textContent ?? ''), seen: Math.min(to, innerHeight) - Math.max(from, under), tall: to - from }
        })
        if (!at) continue
        stops++
        if (at.seen < Math.min(at.tall, 24)) hidden.push(`${key} ${at.name}: ${Math.round(at.seen)} of ${Math.round(at.tall)}px`)
      }
    expect(stops).toBeGreaterThan(20)
    expect(hidden).toEqual([])
  })

test('REQ-025 QA5-06 with doubled text both bars of a phone keep all their links on the screen', async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await textSize(page, 32)
  await gotoReady(page, app.url)
  const links = page.locator('header, nav').locator('a:visible, button:visible')
  await expect(links).toHaveCount(7)
  for (const link of await links.all()) {
    const at = await link.boundingBox()
    expect((at?.x ?? -1) >= 0 && (at?.x ?? 0) + (at?.width ?? 999) <= 390, await link.innerText()).toBe(true)
  }
})

test('REQ-025 QA5-06 with doubled text no page of a phone is wider than the screen', async ({ page, lived }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await textSize(page, 32)
  for (const path of ['/', '/finnish', '/words', '/english', '/memory', '/settings', '/leeches', '/capture']) {
    await gotoReady(page, `${lived.url}${path}`)
    await expect(page.locator('#content [aria-busy=true]')).toHaveCount(0)
    const [size, wide] = await page.evaluate(() => [getComputedStyle(document.documentElement).fontSize, document.documentElement.scrollWidth])
    expect.soft([path, size, wide]).toEqual([path, '32px', 390])
  }
})

for (const [width, height] of [[390, 844], [320, 568], [720, 450]] as const)
  test(`REQ-007 QA5-07 when a step in the drawer is not saved, what failed and "Try again" are in sight, at ${width}px`, async ({ page, part }) => {
    const app = await part({ items: [only('typed')] })
    start(app, PICKED)
    await page.setViewportSize({ width, height })
    await openReview(page, app.url)
    await answerWith(page, 'kissa')
    await drawer(page).getByRole('button', { name: 'I’m unsure of the rule' }).click()
    await expect(drawer(page).getByText(/^Noted/)).toBeVisible()
    await page.route(/_serverFn/, (route) => route.abort())
    await page.keyboard.press('Escape')
    await expect(drawer(page).getByRole('button', { name: 'Try again' })).toBeInViewport({ ratio: 1 })
    await expect(drawer(page).getByText(/Couldn.t reach Vire/)).toBeInViewport({ ratio: 1 })
  })

test('REQ-014 QA5-08 the choice about the first row changes before the file has been read again', async ({ page, app }) => {
  await page.goto(`${app.url}/settings`)
  await page.getByLabel('File to import').setInputFiles({ name: 'words.csv', mimeType: 'text/csv', buffer: Buffer.from('finnish;english\nkissala;cat place\nkoirala;dog place\n') })
  const first = page.getByRole('checkbox', { name: 'The first row names the columns' })
  await expect(first).not.toBeChecked()
  await expect(page.getByText(/^Adds 3 items/)).toBeVisible()
  const answer = await late(page, 'kissala')
  await first.click()
  await answer.sent()
  await expect(first).toBeChecked()
  answer.arrive()
  await expect(page.getByText(/^Adds 2 items/)).toBeVisible()
  await expect(first).toBeChecked()
})

test('REQ-025 QA5-09 QA5-11 English has its own colour in Memory, and a weak deck opens in its own section', async ({ page, lived }) => {
  await page.goto(`${lived.url}/memory`)
  const bars = page.locator('main svg rect')
  await expect(bars.first()).toBeVisible()
  const colours = await bars.evaluateAll((all) => [...new Set(all.map((e) => getComputedStyle(e).fill))])
  expect(colours).toHaveLength(2)
  // The learner's Finnish deck is empty, so the English one stands for both.
  const name = `${PICKED}, English`
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page).toHaveURL(/\/english$/)
  await expect(page.locator('#list')).toHaveText(name)
  // Its list, and not the top of the page.
  await expect(page.locator('#list')).toBeInViewport()
  await expect(page.locator('#list')).toBeFocused()
})

test('REQ-024 QA5-14 a review before anything is started says so', async ({ page, course }) => {
  await page.goto(`${course.url}/review`)
  await expect(page.getByText('Nothing is started yet.')).toBeVisible()
  await expect(page.getByText(/reviews? done/)).toHaveCount(0)
})
