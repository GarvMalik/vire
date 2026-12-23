/** REQ-025: axe on every state in both themes, then what axe does not see. */
import { clean } from './clean'
import { answerWith, drawer, drawerField, expect, field, finished, gradeSaved, grades, openReview, reveal, test } from './helpers'

for (const colorScheme of ['light', 'dark'] as const) {
  test(`REQ-025 axe and width in every state: ${colorScheme}`, async ({ browser, app }) => {
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    await page.goto(app.url)
    await expect(page.getByText('12 to review')).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme)
    await clean(page, 'Today')
    await openReview(page, app.url)
    await clean(page, 'typed card')
    await answerWith(page, 'pöydässä')
    await expect(drawer(page)).toBeVisible()
    await clean(page, 'drawer')
    await drawer(page).getByRole('button', { name: 'I’m unsure of the rule' }).click()
    await drawerField(page).fill('pöydässä')
    await page.keyboard.press('Enter')
    await expect(drawer(page).getByText('This is the inessive')).toHaveCount(2)
    await clean(page, 'drawer with the rule and a second wrong answer')
    await drawer(page).getByRole('button', { name: 'My answer was right' }).click()
    await expect(grades(page)).toBeVisible()
    await clean(page, 'mismatch')
    await page.keyboard.press('e')
    await expect(page.getByRole('dialog', { name: 'Edit card' })).toBeVisible()
    await clean(page, 'edit')
    await page.keyboard.press('Escape')
    await page.keyboard.press('?')
    await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
    await clean(page, 'shortcuts')
    await page.keyboard.press('Escape')
    await gradeSaved(page, '4')
    while (await field(page).count()) {
      await reveal(page)
      await gradeSaved(page, '4')
    }
    await clean(page, 'flip card')
    await reveal(page)
    await clean(page, 'flip card, answer')
    while (!(await finished(page).isVisible())) {
      if (!(await grades(page).isVisible())) await reveal(page)
      await gradeSaved(page, '4')
    }
    await clean(page, 'finished')
    await context.close()
  })
}

test('REQ-025 the theme is set before the first paint, and reduced motion is respected', async ({ browser, shared }) => {
  const context = await browser.newContext({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await context.addInitScript(() => {
    const seen = new MutationObserver(() => {
      if (!document.body) return
      seen.disconnect()
      Object.assign(window, { themeAtBody: document.documentElement.getAttribute('data-theme') })
    })
    seen.observe(document, { childList: true, subtree: true })
  })
  const page = await context.newPage()
  await page.goto(shared.url)
  expect(await page.evaluate(() => (window as unknown as { themeAtBody: string }).themeAtBody)).toBe('dark')
  const moving = await page.evaluate(() =>
    [...document.querySelectorAll('a, button')].filter((e) => /transform|scale|all/.test(getComputedStyle(e).transitionProperty)).length,
  )
  expect(moving).toBe(0)
  await context.close()
})

test('REQ-025 every page has a title of its own', async ({ page, shared }) => {
  const titles: string[] = []
  for (const path of ['/', '/finnish', '/words', '/english', '/memory', '/capture', '/settings', '/leeches', '/words/doubtful', '/review']) {
    await page.goto(shared.url + path)
    await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
    titles.push(await page.title())
  }
  expect(new Set(titles).size, titles.join(' | ')).toBe(titles.length)
})

test('REQ-025 at 200% zoom the answer field is not under the bottom bar', async ({ browser, app }) => {
  // 1440 by 900 at 200%.
  const context = await browser.newContext({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  await openReview(page, app.url)
  await expect(field(page)).toBeFocused()
  const visible = await field(page).evaluate((e) => {
    const box = e.getBoundingClientRect()
    return [0.1, 0.5, 0.9].map((at) => document.elementFromPoint(box.left + box.width / 2, box.top + box.height * at) === e)
  })
  expect(visible).toEqual([true, true, true])
  await context.close()
})

test('REQ-025 Finnish words are marked as Finnish, also inside English text', async ({ page, app }) => {
  await openReview(page, app.url)
  const unmarked = new Set<string>()
  while (!(await finished(page).isVisible())) {
    await reveal(page)
    const found = await page.locator('main').evaluate((main) => {
      const out: string[] = []
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const text = walker.currentNode.nodeValue ?? ''
        const lang = walker.currentNode.parentElement?.closest('[lang]')?.getAttribute('lang')
        if (/[äö]|osoite|omena|bussi|tavata|kerros|nukku/i.test(text) && !text.includes('ä and a') && lang !== 'fi') out.push(text)
      }
      return out
    })
    for (const text of found) unmarked.add(text)
    await gradeSaved(page, '4')
  }
  expect([...unmarked]).toEqual([])
})
