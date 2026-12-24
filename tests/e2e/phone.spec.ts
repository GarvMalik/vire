/** The phone layout of Phase 7.1 (R7.1.6): lists that start in view, one button for the filters, and room for enlarged text. */
import type { Locator, Page } from '@playwright/test'
import { clean } from './clean'
import { cutChoices } from './choices'
import { expect, gotoReady, test } from './helpers'

const PHONE = { width: 390, height: 844 }

/** In view, and not behind the bottom bar. */
async function aboveBar(page: Page, what: Locator) {
  await expect(what).toBeInViewport({ ratio: 1 })
  const [row, bar] = [(await what.boundingBox())!, (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!]
  expect(row.y + row.height).toBeLessThan(bar.y)
}

test('R7.1.6 on a phone the first chapter is in view, and one button opens the filters', async ({ page, course }) => {
  await page.setViewportSize(PHONE)
  await gotoReady(page, `${course.url}/finnish`)
  await aboveBar(page, page.locator('#content li a').first())
  await expect(page.getByLabel('Level')).toBeHidden()
  const filters = page.getByRole('button', { name: /^Filters/ })
  await expect(filters).toHaveAttribute('aria-expanded', 'false')
  await filters.press('Enter')
  await expect(filters).toHaveAttribute('aria-expanded', 'true')
  await page.getByLabel('Level').selectOption('C1')
  await expect(page.locator('#content p[role=status]')).toHaveText('2 of 74 chapters')
  // Closed again, it still says that something is chosen.
  await filters.click()
  await expect(filters).toHaveText('Filters, 1 on')
  await expect(page.getByLabel('Level')).toBeHidden()
  // "Show all" goes away, and focus stays with the filters although the drop-downs are closed.
  await page.getByRole('button', { name: 'Show all' }).press('Enter')
  await expect(page.locator('#content p[role=status]')).toHaveText('74 chapters')
  await expect(filters).toBeFocused()
  await clean(page, 'Finnish with the filters closed')
})

test('R7.1.6 on a phone an open pack starts with its first word in view', async ({ page, course }) => {
  await page.setViewportSize(PHONE)
  await gotoReady(page, `${course.url}/decks`)
  await page.getByRole('button', { name: /^Show words.*British slang/ }).click()
  await aboveBar(page, page.getByRole('list', { name: 'British slang' }).getByRole('link').first())
  await expect(page.getByRole('button', { name: 'Back to packs' })).toBeInViewport({ ratio: 1 })
})

test('R7.1.6 the packs of Decks stand under their headings, and Words has none', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/decks`)
  await expect(page.locator('#content h3')).toHaveText([
    /British slang/,
    /American slang/,
    /Gen Z & internet/,
    /Everyday idioms & reactions/,
    /Precision & C1 swaps/,
  ])
  await page.getByRole('button', { name: 'Expand all' }).click()
  await expect(page.getByRole('button', { name: /^Show words/ })).toHaveCount(11)
  await gotoReady(page, `${course.url}/words`)
  await expect(page.getByRole('button', { name: /^Show words/ })).toHaveCount(11)
  await expect(page.locator('#content h3')).toHaveCount(0)
})

test('R7.1.6 Finnish and Today point to the next chapter, and nothing is locked', async ({ page, course }) => {
  for (const path of ['/', '/finnish']) {
    await gotoReady(page, `${course.url}${path}`)
    const line = page.getByText(/^Next chapter:/).locator('..')
    await expect(line).toContainText('A1.1')
    const link = line.getByRole('link').first()
    const name = await link.innerText()
    await link.click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  }
  // Any other chapter opens as well, the last one too.
  await gotoReady(page, `${course.url}/finnish`)
  await page.getByRole('button', { name: 'Expand all' }).click()
  await page.locator('#content li a').last().click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test('R7.1.6 an item says what it means before it offers to change it', async ({ page, course }) => {
  await page.setViewportSize(PHONE)
  await gotoReady(page, `${course.url}/decks`)
  await page.getByRole('button', { name: /^Show words.*British slang/ }).click()
  await page.getByRole('list', { name: 'British slang' }).getByRole('link', { name: /knackered/ }).click()
  const top = async (what: ReturnType<typeof page.locator>) => (await what.boundingBox())!.y
  const example = page.getByText('I’m absolutely knackered after that run.').first()
  await expect(example).toBeVisible()
  const cards = await top(page.getByRole('heading', { name: 'Cards' }))
  for (const name of [/^Mark as doubtful/, 'Edit item', 'Delete item']) {
    const at = await top(page.getByRole('button', { name }))
    expect(at).toBeGreaterThan(await top(example))
    expect(at).toBeLessThan(cards)
  }
})

test('R7.1.6 with doubled text the five places of the bar are whole, and the bar is no taller', async ({ page, course }) => {
  await page.setViewportSize(PHONE)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.enable')
  for (const px of [16, 20, 24, 32]) {
    await cdp.send('Page.setFontSizes', { fontSizes: { standard: px } })
    await gotoReady(page, `${course.url}/finnish`)
    const bar = page.getByRole('navigation', { name: 'Main' })
    const links = bar.getByRole('link')
    await expect(links).toHaveText(['Today', 'Finnish', 'Words', 'Decks', 'Memory'].map((name) => new RegExp(`${name}$`)))
    const found = await links.evaluateAll((all) => all.map((e) => {
      const words = document.createRange()
      words.selectNodeContents(e.lastElementChild!)
      const [text, box] = [words.getBoundingClientRect(), e.getBoundingClientRect()]
      return { inside: text.left >= box.left && text.right <= box.right && text.bottom <= box.bottom, tall: box.height >= 44, left: text.left, right: text.right, top: text.top }
    }))
    for (const [i, one] of found.entries()) {
      expect([px, i, one.inside, one.tall]).toEqual([px, i, true, true])
      const next = found[i + 1]
      if (next && Math.abs(next.top - one.top) < 2) expect(next.left).toBeGreaterThan(one.right)
    }
    expect((await bar.boundingBox())!.height).toBeLessThanOrEqual(130)
    // In two rows a line above the place would look like one under the place above it.
    const marked = await links.nth(1).evaluate((e) => [getComputedStyle(e).textDecorationLine, getComputedStyle(e).borderTopWidth])
    expect(marked).toEqual(found[4]!.top > found[0]!.top ? ['underline', '0px'] : ['none', '2px'])
  }
})

test('R7.1.6 with doubled text every choice in the drop-downs of Settings can be read whole', async ({ page, course }) => {
  await page.setViewportSize(PHONE)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.enable')
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  await gotoReady(page, `${course.url}/settings`)
  await expect(page.locator('#content select')).not.toHaveCount(0)
  expect(await cutChoices(page)).toEqual([])
})

test('R7.1.6 with doubled text at 320px nothing runs off the side', async ({ page, course }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.enable')
  await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } })
  for (const path of ['/', '/finnish', '/words', '/decks', '/settings?tab=data', '/capture']) {
    await gotoReady(page, `${course.url}${path}`)
    await expect(page.locator('#content')).not.toBeEmpty()
    if (path === '/decks') await page.getByRole('button', { name: /^Start pack/ }).first().click()
    if (path === '/decks') await expect(page.getByRole('button', { name: /^Stop new cards/ })).toBeVisible()
    if (path === '/settings?tab=data') await expect(page.getByRole('link', { name: 'Instructions for an AI' })).toBeVisible()
    expect([path, await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)]).toEqual([path, 0])
  }
})
