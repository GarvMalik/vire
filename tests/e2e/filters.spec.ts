import { cutChoices } from './choices'
import { clean } from './clean'
import { expect, gotoReady, PICKED, reveal, start, test, undoButton, type Card } from './helpers'

test('REQ-027 chapters by level and progress, kept on the way back, and shown again all at once', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/finnish`)
  const status = page.locator('#content p[role=status]')
  const links = page.locator('#content li a')
  await expect(status).toHaveText('74 chapters')
  await page.getByLabel('Level').selectOption('C1')
  await expect(status).toHaveText('2 of 74 chapters')
  await expect(links).toHaveCount(2)
  for (const text of await links.allInnerTexts()) expect(text).toContain('C1')

  await links.first().press('Enter')
  await expect(page.getByRole('link', { name: 'Back', exact: true })).toBeVisible()
  await page.goBack()
  await expect(links).toHaveCount(2)
  await expect(links.first()).toBeFocused()
  await expect(page.getByLabel('Level')).toHaveValue('C1')

  await page.getByLabel('Progress').selectOption('Settled')
  await expect(status).toHaveText('No chapter fits these filters.')
  await page.getByRole('button', { name: 'Show all' }).press('Enter')
  await expect(status).toHaveText('74 chapters')
})

test('REQ-027 what was studied last comes first, with the day', async ({ page, lived }) => {
  await gotoReady(page, `${lived.url}/finnish`)
  await page.getByLabel('Order').selectOption('Recently seen')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Recently seen first'])
  await expect(page.locator('#content li a').first()).toContainText(/seen (today|yesterday|\d+ days ago)/)
  await clean(page, 'chapters by when they were seen')

  await gotoReady(page, `${lived.url}/words?tab=all`)
  await page.getByLabel('Order').selectOption('Recently seen')
  const list = page.getByRole('list', { name: 'Words' })
  await expect(list.getByRole('link').first()).toContainText(/seen (today|yesterday|\d+ days ago)/)
  await clean(page, 'words by when they were seen')
})

test('REQ-027 filters work with search, a pack and the pages of the list', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/words?tab=all`)
  const status = page.locator('#content p[role=status]')
  // The first request of a new app loads the whole course.
  await expect(status).toContainText('1 to 50 of', { timeout: 20_000 })
  const all = await status.innerText()
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(status).toContainText('51 to 100')
  await page.getByLabel('Level').selectOption('A1')
  await expect(status).toContainText(/^1 to 50 of/)
  await page.getByRole('searchbox').fill('talo')
  await expect(status).toHaveText(/^\d+ items?$/)
  await page.getByLabel('Progress').selectOption('Settled')
  await expect(status).toHaveText('Nothing matches “talo” with these filters.')
  await page.getByRole('tab', { name: /^Packs/ }).click()
  await page.getByRole('button', { name: /^Show words.*Core vocabulary/ }).click()
  await expect(page.getByLabel('Level')).toHaveValue('')
  await page.getByRole('button', { name: 'Back to packs' }).click()
  await page.getByRole('tab', { name: 'All words' }).click()
  await expect(status).toHaveText(all)
  await page.getByLabel('Order').selectOption('Recently seen')
  await expect(page.getByRole('list', { name: 'Words' }).getByRole('link').first()).toContainText('not seen yet')
  await gotoReady(page, `${course.url}/decks?tab=all`)
  await page.getByLabel('Level').selectOption('C2')
  await expect(page.getByRole('list', { name: 'Decks' }).getByRole('link').first()).toContainText('C2')
})

test('R7.1.5 Decks filters by region and by what is safe at work', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/decks`)
  const status = page.locator('#content p[role=status]').last()
  await page.getByRole('button', { name: /^Show words.*British slang/ }).click()
  await expect(status).toHaveText('12 items')
  // The introduction comes with the pack.
  await expect(page.getByText('Slang you will hear every day in Britain')).toBeVisible()
  const list = page.getByRole('list', { name: 'British slang' })
  await page.getByRole('button', { name: /^More filters/ }).click()
  await page.getByLabel('Rudeness').selectOption('Safe at work')
  await expect(status).toHaveText('10 items')
  await expect(list.getByRole('link', { name: /gutted/ })).toBeVisible()
  await expect(list.getByRole('link', { name: /knackered|arsed/ })).toHaveCount(0)
  await page.getByLabel('Rudeness').selectOption('Rude')
  await expect(status).toHaveText('1 item')
  await page.getByRole('button', { name: 'Show all' }).click()
  await page.getByRole('button', { name: 'Back to packs' }).click()
  await page.getByRole('tab', { name: 'All items' }).click()
  await page.getByLabel('Region').selectOption('Australian')
  await expect(status).toHaveText('2 items')
  await clean(page, 'decks by region')

  await page.getByRole('link', { name: /arvo/ }).click()
  await expect(page.getByText('Very common')).toBeVisible()
  await expect(page.getByText('Here to stay (checked December 2026)')).toBeVisible()
  // Words is for Finnish, which has no such fields.
  await gotoReady(page, `${course.url}/words?tab=all`)
  await expect(page.getByLabel('Region')).toHaveCount(0)
})

test('R7.5.1 R7.5.2 Batch 1 sub-packs appear under their Decks groups and mix-new-packs saves in Settings', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/decks`)
  await page.getByRole('button', { name: 'Expand all' }).click()
  for (const title of ['Daily life and moods', 'Plans and reactions', 'Social and online', 'Everyday idioms and reactions']) {
    await expect(page.getByRole('button', { name: new RegExp(`^Show words.*${title}`) })).toBeVisible()
  }
  await page.getByRole('button', { name: /^Show words.*Daily life and moods/ }).click()
  await expect(page.getByRole('list', { name: 'Daily life and moods' }).getByRole('link')).toHaveCount(30)

  await gotoReady(page, `${course.url}/settings`)
  const mix = page.getByLabel('Mix new cards across started packs')
  await expect(mix).not.toBeChecked()
  await mix.check()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Mix new cards across started packs')).toBeChecked()
})

test('R7.2.4 lists what nobody has read apart from what is in doubt', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/words?tab=all`)
  const status = page.locator('#content p[role=status]')
  await expect(status).toContainText('1 to 50 of', { timeout: 20_000 })
  const reading = page.getByLabel('Reading')
  const list = page.getByRole('list', { name: 'Words' }).getByRole('link')
  await reading.selectOption('Not read yet')
  await expect(status).toHaveText(/^1 to 50 of \d+$/)
  await expect(list).toHaveCount(50)
  for (const text of await list.allInnerTexts()) expect(text).toContain('not read yet')
  await reading.selectOption('In doubt')
  await expect(status).toHaveText(/^\d+ items$/)
  const inDoubt = await list.count()
  for (const text of await list.allInnerTexts()) expect(text).toContain('in doubt')
  await clean(page, 'words in doubt')
  // The page of doubtful items holds the same ones, and none of the many that only wait for a reader.
  await page.getByRole('link', { name: /^Doubtful items/ }).click()
  await expect(page.getByRole('heading', { name: 'The author was not sure' })).toBeVisible()
  await expect(page.locator('#content li')).toHaveCount(inDoubt)
  expect(inDoubt).toBeLessThan(30)

  await gotoReady(page, `${course.url}/finnish`)
  await reading.selectOption('Not read yet')
  await expect(status).toHaveText(/^\d+ of 74 chapters$/)
  const chapters = page.locator('#content section li a')
  await expect(chapters.filter({ hasText: 'Feeling causatives' })).toHaveCount(1)
  // Every item of this one has been read.
  await expect(chapters.filter({ hasText: 'Vowel harmony' })).toHaveCount(0)
})

test('REQ-027 QA5-19 a list that got shorter through study does not come back empty', async ({ page, part }) => {
  const flip = (c: Card) => c.mode === 'flip'
  const app = await part({ items: Array.from({ length: 52 }, () => ({ find: (n: { key: string; cards: Card[] }) => n.key.startsWith('fi.') && n.cards.some(flip), cards: flip })) })
  start(app, PICKED)
  await gotoReady(page, `${app.url}/words?tab=all`)
  const status = page.locator('#content p[role=status]')
  await page.getByLabel('Progress').selectOption('Not seen yet')
  await expect(status).toHaveText('1 to 50 of 52')
  await page.getByRole('button', { name: 'Next' }).click()
  await expect(status).toHaveText('51 to 52 of 52')
  const to = (name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click()
  await to('Today')
  await page.locator('#content').getByRole('link', { name: /^Start/ }).first().click()
  for (let n = 0; n < 3; n++) {
    await reveal(page)
    await page.keyboard.press('3')
    await expect(undoButton(page)).toBeVisible()
  }
  await page.getByRole('link', { name: 'Leave review' }).click()
  await to('Words')
  // 49 are left, so there is no second page any more.
  await expect(status).toHaveText('49 items')
  await expect(page.getByRole('list', { name: 'Words' }).getByRole('link')).toHaveCount(49)
})

test('REQ-027 a slow answer to an earlier filter does not replace the list of the later one', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/words?tab=all`)
  const status = page.locator('#content p[role=status]')
  await expect(status).toContainText('1 to 50 of', { timeout: 20_000 })
  let arrive = () => {}
  let sent = false
  const wait = new Promise<void>((done) => (arrive = done))
  await page.route(/_serverFn/, async (route) => {
    if (!(decodeURIComponent(route.request().url()) + (route.request().postData() ?? '')).includes('"A1"')) return route.continue()
    const response = await route.fetch()
    sent = true
    await wait
    await route.fulfill({ response })
  })
  await page.getByLabel('Level').selectOption('A1')
  await expect.poll(() => sent).toBe(true)
  await page.getByLabel('Level').selectOption('B2')
  await expect(status).toHaveText('47 items')
  const late = page.waitForResponse((r) => (decodeURIComponent(r.url()) + (r.request().postData() ?? '')).includes('"A1"'))
  arrive()
  await (await late).finished()
  await page.waitForTimeout(100)
  await expect(status).toHaveText('47 items')
})

test('REQ-027 QA5-20 QA5-25 "Show all" leaves focus on the filters, and a search says how it is ordered', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/words?tab=all`)
  await expect(page.locator('#content p[role=status]')).toContainText('1 to 50 of', { timeout: 20_000 })
  await page.getByLabel('Level').selectOption('B1')
  await page.getByRole('button', { name: 'Show all' }).press('Enter')
  await expect(page.getByLabel('Level')).toBeFocused()
  await expect(page.getByLabel('Order').locator('option').first()).toHaveText('A to Z')
  await page.getByRole('searchbox').fill('talo')
  await expect(page.getByLabel('Order').locator('option').first()).toHaveText('Best match')
})

test('REQ-027 QA5-24 a weak deck opened in another tab is shown there, and changes nothing here', async ({ page, lived }) => {
  await gotoReady(page, `${lived.url}/memory`)
  const name = `${PICKED}, English`
  const link = page.getByRole('link', { name, exact: true })
  const href = await link.getAttribute('href')
  const other = await page.context().newPage()
  await other.goto(`${lived.url}${href}`)
  await expect(other.locator('#list')).toHaveText(name)
  await expect(other.locator('#list')).toBeInViewport()
  // The address no longer says so, and cannot disagree with the list later (QA5-27).
  await expect(other).toHaveURL(/\/decks$/)
  // A pack that is not there gives the whole list.
  for (const pack of ['nonsense', '0190a000-0000-7000-8000-000000000009']) {
    await other.goto(`${lived.url}/decks?pack=${pack}`)
    await expect(other.locator('#content p[role=status]').filter({ hasText: /item/ })).toBeVisible()
    await expect(other.locator('#list')).toHaveText('All items')
  }
  await expect(other.getByRole('navigation', { name: 'Main' }).locator('[aria-current=page]')).toHaveAccessibleName('Decks')
})

for (const [width, px] of [[320, 16], [390, 32]] as const)
  test(`REQ-027 REQ-025 QA5-21 QA5-22 nothing in a row or a filter covers or cuts another, at ${width}px with ${px}px text`, async ({ page, lived }) => {
    await page.setViewportSize({ width, height: 844 })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Page.enable')
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: px } })
    await gotoReady(page, `${lived.url}/words?tab=all`)
    const row = page.getByRole('list', { name: 'Words' }).getByRole('link').first()
    await row.click()
    await page.getByRole('button', { name: /^Mark as doubtful/ }).click()
    if (await page.getByRole('button', { name: 'Mark it' }).isVisible()) await page.getByRole('button', { name: 'Mark it' }).click()
    await expect(page.getByText('Marked as doubtful.')).toBeAttached()
    await gotoReady(page, `${lived.url}/words?tab=all`)
    await page.getByRole('button', { name: 'Filters' }).click()
    await page.getByLabel('Order').selectOption('Recently seen')
    await expect(row).toContainText('seen')
    const covered = await page.evaluate(() => {
      const out: string[] = []
      for (const link of document.querySelectorAll('#content li > a')) {
        const boxes = [...link.querySelectorAll('span')].filter((e) => !e.querySelector('span')).map((e) => e.getBoundingClientRect())
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 6 && b.top < a.bottom - 6) out.push(link.textContent ?? '')
        }))
      }
      return out
    })
    expect(covered).toEqual([])
    // Whatever is chosen, in every drop-down of Decks, which has the most.
    await gotoReady(page, `${lived.url}/decks?tab=all`)
    await page.getByRole('button', { name: 'Filters' }).click()
    await page.getByRole('button', { name: /^More filters/ }).click()
    expect(await cutChoices(page)).toEqual([])
  })
