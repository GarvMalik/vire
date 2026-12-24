/** REQ-025 and REQ-017: the views and layers that the two accessible files leave out, and Tab, Escape and focus on every page. */
import type { Locator, Page } from '@playwright/test'
import { clean } from './clean'
import { answerWith, drawer, expect, gotoReady, gradeSaved, isGrade, openReview, PICKED, prompt, reveal, start, test, type App } from './helpers'

const PAGES = ['/', '/finnish', '/words', '/decks', '/memory', '/settings', '/leeches', '/words/doubtful', '/capture'] as const
const settled = async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  // Skeletons are gone and what is read from the server is there.
  await page.waitForLoadState('networkidle')
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`REQ-025 chapters, words, items, capture and doubts: ${colorScheme}`, async ({ browser, part }) => {
    test.setTimeout(120_000)
    const app = await part({ chapters: ['fi.object.decision', 'fi.object.partitive-verbs'], items: [{ find: (n) => n.key.startsWith('en.') }, { find: (n) => n.key.startsWith('fi.') }] })
    start(app)
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    for (const path of ['/finnish', '/words', '/decks', '/words/doubtful']) {
      await gotoReady(page, app.url + path)
      await settled(page)
      await clean(page, path)
    }
    await gotoReady(page, `${app.url}/finnish`)
    await page.locator('#content li a[href^="/finnish/"]').last().click()
    await expect(page.getByRole('heading', { name: 'What you practise' })).toBeVisible()
    await clean(page, 'a chapter')
    for (const section of ['/words', '/decks']) {
      await gotoReady(page, app.url + section)
      await settled(page)
      await page.getByRole('button', { name: /^Show words/ }).first().click()
      await page.getByRole('list', { name: 'Words' }).or(page.locator('#content ul')).getByRole('link').last().click()
      await expect(page).toHaveURL(/\/(words|decks)\/[0-9a-f-]{36}/)
      await settled(page)
      await clean(page, `an item under ${section}`)
      await page.keyboard.press('d')
      await expect(page.getByText('Marked as doubtful.')).toBeVisible()
      await page.getByRole('button', { name: 'Add a reason' }).click()
      await expect(page.getByRole('dialog', { name: 'Why is it doubtful?' })).toBeVisible()
      await clean(page, 'the reason for a doubt')
      await page.keyboard.press('Escape')
    }
    await gotoReady(page, `${app.url}/words/doubtful`)
    await expect(page.getByRole('heading', { name: 'Marked by you' })).toBeVisible()
    await clean(page, 'doubtful items, two marked')

    await gotoReady(page, app.url)
    await page.keyboard.press('n')
    const panel = page.getByRole('dialog', { name: 'Capture' })
    await clean(page, 'capture')
    await panel.getByRole('textbox', { name: 'Word, sentence, concept or link' }).fill('omena')
    await page.keyboard.press('Enter')
    await expect(panel.getByRole('textbox', { name: 'Meaning', exact: true })).toBeVisible()
    await panel.getByRole('button', { name: 'Add a card of your own' }).click()
    await clean(page, 'capture by hand')
    await panel.getByRole('textbox', { name: 'Meaning', exact: true }).fill('apple')
    await panel.getByRole('button', { name: 'Remove this card' }).click()
    await panel.getByRole('button', { name: /^Add 2 cards/ }).click()
    await expect(panel.getByRole('status')).toContainText('Added 2 cards')
    await clean(page, 'capture, added')
    await page.keyboard.press('Escape')

    // A grade that cannot be saved, and the question on leaving.
    await openReview(page, app.url)
    await reveal(page)
    await page.route(/\/_serverFn\//, (route) => (isGrade(route.request()) ? route.abort() : route.continue()))
    await page.keyboard.press('3')
    await expect(page.getByRole('status')).toContainText('Good is not saved yet')
    await clean(page, 'a grade that is not saved')
    await page.getByRole('link', { name: 'Leave review' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await clean(page, 'leave without saving')
    await context.close()
  })

  test(`REQ-025 when the app has stopped, every page says so and offers to try again: ${colorScheme}`, async ({ browser, app }) => {
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    await page.route(/\/_serverFn\//, (route) => route.abort())
    for (const path of ['/', '/finnish', '/words', '/memory', '/leeches', '/review'] as const) {
      await page.goto(app.url + path)
      await expect(page.getByRole('button', { name: 'Try again' }).first(), path).toBeVisible()
      await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first(), path).toBeVisible()
      await clean(page, `${path} without a server`)
    }
    await context.close()
  })
}

type Stop = { what: string; seen: boolean; ring: boolean; top: number; key: string }
/** What has focus, whether anything covers it, and whether it shows that it has focus. */
const focused = (page: Page) =>
  page.evaluate((): Stop | null => {
    const e = document.activeElement
    if (!(e instanceof HTMLElement) || e === document.body) return null
    const box = e.getBoundingClientRect()
    const at = [0.25, 0.5, 0.75].map((y) => document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, box.left + Math.min(box.width / 2, 40))), box.top + box.height * y))
    const style = getComputedStyle(e)
    const mark = getComputedStyle(e, '::before')
    e.dataset.stop ??= String((((window as unknown as { stops?: number }).stops ??= 0), ++(window as unknown as { stops: number }).stops))
    return {
      what: `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.textContent ?? e.id).trim().slice(0, 50)}`,
      seen: at.some((hit) => hit !== null && (e.contains(hit) || hit.contains(e))) && box.bottom > 0 && box.top < innerHeight,
      ring: (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 && style.outlineColor !== 'rgba(0, 0, 0, 0)') || (mark.width === '2px' && mark.position === 'absolute'),
      top: box.top + scrollY,
      key: e.dataset.stop,
    }
  })

for (const [width, height] of [[1440, 900], [390, 844], [320, 568], [720, 450]] as const) {
  test(`REQ-017 REQ-025 Tab goes through every page, each stop is in sight and marked, at ${width}px`, async ({ browser, lived }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({ viewport: { width, height } })
    const page = await context.newPage()
    const bad: string[] = []
    for (const path of PAGES) {
      await gotoReady(page, lived.url + path)
      await settled(page)
      const all = await page.locator('a[href]:visible, button:visible, input:visible, select:visible, textarea:visible, summary:visible').count()
      const stops: Stop[] = []
      for (let i = 0; i < all + 20; i++) {
        await page.keyboard.press('Tab')
        const now = await focused(page)
        if (!now || stops.some((s) => s.key === now.key)) break
        stops.push(now)
      }
      bad.push(...stops.filter((s) => !s.seen).map((s) => `${path}: out of sight: ${s.what}`), ...stops.filter((s) => !s.ring).map((s) => `${path}: no mark: ${s.what}`))
      // A group of radio buttons or a WAI-ARIA tablist is one Tab stop (arrow keys move inside).
      const radios = await page.locator('input[type=radio]:visible').count()
      const groups = await page.locator('input[type=radio]:visible').evaluateAll((list) => new Set(list.map((e) => (e as HTMLInputElement).name)).size)
      const tabs = await page.locator('[role="tab"]:visible').count()
      const tablists = await page.locator('[role="tablist"]:visible').count()
      expect.soft(stops.length, `${path}: stops, of ${all} controls`).toBeGreaterThanOrEqual(all - radios + groups - tabs + tablists)
    }
    expect(bad).toEqual([])
    await context.close()
  })
}

/** Opens a layer with a key from a control, and checks that focus goes in, stays in, and comes back. */
async function layer(page: Page, from: Locator, open: () => Promise<void>, dialog: Locator, name: string) {
  await from.focus()
  await open()
  await expect(dialog, name).toBeVisible()
  const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest('dialog[open]')))
  expect(await inside(), `${name}: focus goes in`).toBe(true)
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press(i < 20 ? 'Tab' : 'Shift+Tab')
    // Between the last stop and the first the browser itself has focus, and never the page behind.
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest('dialog[open]'))), `${name}: Tab ${i} stays in`).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(dialog, name).toHaveCount(0)
  await expect(from, `${name}: focus comes back`).toBeFocused()
}

for (const [width, height] of [[1440, 900], [390, 844]] as const)
  test(`REQ-017 every layer takes focus, keeps it and gives it back, at ${width}px`, async ({ browser, lived }) => {
    test.setTimeout(60_000)
    const context = await browser.newContext({ viewport: { width, height } })
    const page = await context.newPage()
    const go = async (path: string) => {
      await gotoReady(page, lived.url + path)
      await settled(page)
    }
    await go('/')
    const capture = page.getByRole('button', { name: 'Capture' }).and(page.locator(':visible'))
    const captureDialog = page.getByRole('dialog', { name: 'Capture' })
    await layer(page, capture, () => page.keyboard.press('Enter'), captureDialog, 'capture by its button')
    await layer(page, capture, () => page.keyboard.press('n'), captureDialog, 'capture by N')
    await layer(page, capture, () => page.keyboard.press('ControlOrMeta+k'), captureDialog, 'capture by Cmd+K')
    await layer(page, capture, () => page.keyboard.press('?'), page.getByRole('dialog', { name: 'Keyboard shortcuts' }), 'shortcuts')
    await go('/finnish')
    await layer(page, page.getByRole('button', { name: 'Make a chapter' }), () => page.keyboard.press('Enter'), page.getByRole('dialog'), 'make a chapter')
    await page.getByRole('button', { name: 'Make a chapter' }).press('Enter')
    await page.getByRole('dialog').getByRole('textbox', { name: 'Name' }).fill('Oma luku')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Oma luku' })).toBeVisible()
    for (const name of ['Add or take out items', 'Contrast sets']) await layer(page, page.getByRole('button', { name }), () => page.keyboard.press('Enter'), page.getByRole('dialog'), name)
    await go('/settings?tab=data')
    await page.getByRole('button', { name: /Older file backups/ }).click()
    const restore = page.getByRole('button', { name: /^Restore the copy/ }).first()
    await layer(page, restore, () => page.keyboard.press('Enter'), page.getByRole('dialog', { name: 'Restore a backup' }), 'restore')
    await context.close()
  })

test('REQ-017 REQ-007 the drawer keeps focus, and Esc skips the step and goes on to the next card', async ({ page, app }: { page: Page; app: App }) => {
  await openReview(page, app.url)
  const first = await prompt(page).innerText()
  await answerWith(page, 'kissa')
  await expect(drawer(page)).toBeVisible()
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press(i < 12 ? 'Tab' : 'Shift+Tab')
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest('dialog[open]')))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toHaveCount(0)
  await expect(prompt(page)).not.toHaveText(first)
  // Straight on: the next card has focus and takes keys.
  await reveal(page)
  await gradeSaved(page, '4')
})

test('REQ-018 single keys can be turned off: they do nothing, and Cmd and Space still work', async ({ page, part }) => {
  const app = await part({ items: [{ find: (n) => n.cards.some((c) => c.mode === 'flip'), cards: (c) => c.mode === 'flip' }] })
  start(app, PICKED)
  await gotoReady(page, `${app.url}/settings`)
  await page.getByRole('checkbox', { name: /single/i }).uncheck()
  await page.getByRole('button', { name: /^Save/ }).first().press('Enter')
  await expect(page.locator('html')).toHaveAttribute('data-single-keys', 'off')
  await openReview(page, app.url)
  for (const key of ['n', '?', 'z', '[']) await page.keyboard.press(key)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(page.getByRole('group', { name: 'How well did you remember it?' })).toBeVisible()
  for (const key of ['1', '2', '3', '4', 'e', 'd']) await page.keyboard.press(key)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'How well did you remember it?' })).toBeVisible()
  await page.keyboard.press('ControlOrMeta+k')
  await expect(page.getByRole('dialog', { name: 'Capture' })).toBeVisible()
})
