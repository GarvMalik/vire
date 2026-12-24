/** The fixes to QA5-01 to 15, and what they might have broken. The tests for QA5-16, 17 and 35 failed when they were written. */
import { execFileSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { answerWith, asked, choices, drawer, drawerField, expect, gotoReady, logs, openReview, PICKED, query, reveal, start, test, undoButton, type App, type Card } from './helpers'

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
  for (const path of ['/', '/finnish', '/words', '/decks', '/memory', '/settings', '/leeches', '/capture']) {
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
  await page.goto(`${app.url}/settings?tab=data`)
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
  await expect(page).toHaveURL(/\/decks$/)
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

test('REQ-008 REQ-025 QA5-35 why a card could not be brought back can be read on a phone', async ({ page, app }) => {
  await openReview(page, app.url)
  const db = new DatabaseSync(join(app.dir, 'vire.db'))
  db.prepare('UPDATE cards SET suspended_at = ? WHERE id = (SELECT id FROM cards LIMIT 1)').run(app.now())
  db.close()
  await gotoReady(page, `${app.url}/memory`)
  const list = page.getByRole('region', { name: 'Suspended cards' })
  const back = list.getByRole('button', { name: /^Bring back/ })
  await expect(back).toBeVisible()
  await page.route(/_serverFn/, (route) => route.abort())
  await back.press('Enter')
  await expect(list.getByRole('alert')).toContainText("Couldn't reach Vire.")
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 })
    expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px scrolls sideways`).toBeLessThanOrEqual(width)
  }
})

test('REQ-028 REQ-002 QA5-36 a grade given after the session ended is kept, and saved once after signing in on the page', async ({ page, app }) => {
  const password = 'correct horse battery'
  const phone = (args: string[], input = '') =>
    execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/server/access-cli.ts', ...args], { env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: app.dir }, input })
  const signIn = async (tab: Page) => {
    await tab.goto(app.url)
    await tab.getByLabel('Password').fill(password)
    await tab.keyboard.press('Enter')
    await expect(tab.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  }
  await gotoReady(page, app.url)
  phone(['on', 'mac.example.ts.net'], `${password}\n${password}\n`)
  await signIn(page)
  await openReview(page, app.url)
  await reveal(page)
  phone(['sign-out'])
  await page.keyboard.press('3')
  const again = page.getByRole('dialog', { name: 'Sign in again' })
  await expect(again).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText(/You are signed out.* Good is not saved yet\./)).toBeVisible()
  expect(logs(app.dir)).toEqual([])
  await page.getByRole('button', { name: 'Try again' }).click()
  await again.getByLabel('Password').fill(password)
  await page.keyboard.press('Enter')
  await expect(again).toHaveCount(0)
  await expect(undoButton(page)).toBeVisible()
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([[3, 0]])
})

test('REQ-028 REQ-007 signing in over the drawer and over a form: Escape closes only the question, and each write is done once', async ({ page, app }) => {
  // Digits, a space and letters that are shortcuts outside a field.
  const password = '1234 undo [z] keen'
  const phone = (args: string[], input = '') =>
    execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/server/access-cli.ts', ...args], { env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: app.dir }, input })
  const again = page.getByRole('dialog', { name: 'Sign in again' })
  const signIn = async () => {
    await expect(again.getByLabel('Password')).toBeFocused()
    await page.keyboard.type(password)
    await page.keyboard.press('Enter')
    await expect(again).toHaveCount(0)
  }
  await gotoReady(page, app.url)
  phone(['on', 'mac.example.ts.net'], `${password}\n${password}\n`)
  await page.goto(`${app.url}/review`)
  await page.getByLabel('Password').fill(password)
  await page.keyboard.press('Enter')

  await answerWith(page, 'pöytä')
  await expect(drawer(page)).toBeVisible()
  phone(['sign-out'])
  await drawer(page).getByRole('button', { name: /unsure of the rule/ }).press('Enter')
  await expect(again).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(again).toHaveCount(0)
  await expect(drawer(page)).toContainText('You are signed out. Try again to sign in. Your choice is not saved yet.')
  await drawer(page).getByRole('button', { name: 'Try again' }).press('Enter')
  await signIn()
  await expect(drawerField(page)).toBeFocused()
  expect(query(app.dir, 'SELECT cause, skipped FROM remediations')).toEqual([{ cause: 'gap', skipped: 0 }])
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([[1, 0]])

  await page.goto(`${app.url}/words`)
  await page.getByRole('button', { name: 'Make a deck' }).click()
  const form = page.getByRole('dialog', { name: 'Make a deck' })
  await form.getByRole('textbox', { name: 'Name' }).fill('Only once')
  phone(['sign-out'])
  await page.keyboard.press('Enter')
  await signIn()
  await expect(form).toHaveCount(0)
  expect(query(app.dir, "SELECT count(*) AS n FROM collections WHERE title = 'Only once'")).toEqual([{ n: 1 }])
})

test('REQ-028 a write whose answer is lost as the session ends is not done a second time', async ({ page, app }) => {
  const password = 'correct horse battery'
  const phone = (args: string[], input = '') =>
    execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/server/access-cli.ts', ...args], { env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: app.dir }, input })
  await gotoReady(page, app.url)
  phone(['on', 'mac.example.ts.net'], `${password}\n${password}\n`)
  await page.goto(`${app.url}/words`)
  await page.getByLabel('Password').fill(password)
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Make a deck' }).click()
  const form = page.getByRole('dialog', { name: 'Make a deck' })
  await form.getByRole('textbox', { name: 'Name' }).fill('Only once')
  await page.route(/_serverFn/, async (route) => {
    if (!(route.request().postData() ?? '').includes('Only once')) return route.continue()
    await route.fetch()
    phone(['sign-out'])
    await route.abort()
  })
  await page.keyboard.press('Enter')
  await expect(form.getByRole('alert')).toContainText("Couldn't reach Vire.")
  await expect(page.getByRole('dialog', { name: 'Sign in again' })).toHaveCount(0)
  expect(query(app.dir, "SELECT count(*) AS n FROM collections WHERE title = 'Only once'")).toEqual([{ n: 1 }])
})
