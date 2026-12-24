/** Journey (b), the parts that contrast.spec.ts leaves out: reading a chapter, the decision tree, and both registers with their sound. REQ-011, REQ-017. */
import type { Page } from '@playwright/test'
import { answer, expect, gotoReady, grades, openReview, PICKED, prompt, reveal, start, test, type Card } from './helpers'

const said = (page: Page) => {
  const all: { text: string; rate: string }[] = []
  page.on('request', (r) => {
    const body = r.postData() ?? ''
    if (body.includes('"rate"')) all.push({ text: body, rate: body.includes('"slow"') ? 'slow' : 'normal' })
  })
  return all
}
const spokenCard = (c: Card) => c.mode === 'typed' && Boolean(c.answer.examples[0]?.spoken) && c.answer.examples[0]?.spoken !== c.answer.examples[0]?.standard

test('REQ-011 REQ-017 R switches the registers after the reveal, and A and Shift+A say the one that is chosen', async ({ page, part }) => {
  const app = await part({ items: [{ find: (n) => n.cards.some(spokenCard), cards: spokenCard }] })
  start(app, PICKED)
  const heard = said(page)
  await page.route(/\/_serverFn\//, (route) => ((route.request().postData() ?? '').includes('"rate"') ? route.abort() : route.continue()))
  await openReview(page, app.url)
  await reveal(page)
  await expect(answer(page)).toBeFocused()
  const [standard, spoken] = [page.locator('main dt', { hasText: /^Standard$/ }).first(), page.locator('main dt', { hasText: /^Spoken$/ }).first()]
  await expect(standard).toBeVisible()
  await expect(spoken).toBeVisible()
  const ink = (of: typeof standard) => of.locator('xpath=following-sibling::dd[1]').evaluate((e) => getComputedStyle(e).color)
  const text = async (of: typeof standard) => (await of.locator('xpath=following-sibling::dd[1]').innerText()).trim()
  const [strong, weak] = [await ink(standard), await ink(spoken)]
  expect(strong).not.toBe(weak)
  await page.keyboard.press('r')
  await expect.poll(() => ink(spoken)).toBe(strong)
  expect(await ink(standard)).toBe(weak)
  await expect(page.getByRole('button', { name: /^Standard/ })).toBeVisible()

  // What is played now is the spoken spelling.
  await page.keyboard.press('a')
  await expect.poll(() => heard.length).toBe(1)
  expect(heard[0]?.text).toContain(await text(spoken))
  await page.keyboard.press('Shift+A')
  await expect.poll(() => heard.length).toBe(2)
  expect(heard[1]?.text).toContain(await text(spoken))
  expect(heard.map((h) => h.rate)).toEqual(['normal', 'slow'])
  await page.keyboard.press('r')
  await expect.poll(() => ink(standard)).toBe(strong)
  await expect(grades(page)).toBeVisible()
})

test('REQ-017 a chapter from the table of contents, its examples in both registers, and the object tree by digits, arrows and Enter', async ({ page, part }) => {
  const app = await part({ chapters: ['fi.object.decision'] })
  const heard = said(page)
  await page.route(/\/_serverFn\//, (route) => ((route.request().postData() ?? '').includes('"rate"') ? route.abort() : route.continue()))
  await gotoReady(page, `${app.url}/finnish`)
  await page.locator('#content li a[href^="/finnish/"]').first().press('Enter')
  await expect(page.getByRole('heading', { name: 'What you practise' })).toBeVisible()
  await expect(page.locator('main dt', { hasText: /^Standard$/ }).first()).toBeVisible()
  await expect(page.locator('main dt', { hasText: /^Spoken$/ }).first()).toBeVisible()
  await page.keyboard.press('a')
  await expect.poll(() => heard.length).toBe(1)

  const tree = page.getByRole('region', { name: 'Which object? Ask in turn' })
  await expect(tree.getByRole('listitem')).toHaveCount(1)
  // Every way through ends in an answer.
  const ends = new Set<string>()
  for (const way of ['2222', '1', '21', '221', '2221']) {
    for (const digit of way) {
      if ((await tree.getByRole('button', { name: /^Yes/ }).count()) === 0) break
      await page.keyboard.press(digit)
    }
    if ((await tree.getByRole('button', { name: /^Yes/ }).count()) === 0) {
      await expect(tree.locator('p[tabindex="-1"]')).toBeFocused()
      ends.add(await tree.locator('p[tabindex="-1"]').innerText())
    }
    await tree.getByRole('button', { name: 'Start again' }).press('Enter')
  }
  expect(ends.size).toBeGreaterThan(1)
  await tree.getByRole('button', { name: /^Yes/ }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tree.getByRole('button', { name: /^No/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tree.getByRole('listitem').first()).toContainText('No')
  await expect(prompt(page)).toHaveCount(0)
})
