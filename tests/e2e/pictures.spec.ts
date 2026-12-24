import { clean } from './clean'
import { answer, answerWith, expect, field, findAnywhere, gotoReady, openReview, PICKED, prompt, reveal, start, test, type Part } from './helpers'

const KOIRA: Part = { items: [{ find: (n) => n.key === 'fi.core.koira', cards: (c) => c.mode === 'flip' }] }

test('REQ-029 a picture comes with the answer and never before it', async ({ page, part }) => {
  const app = await part(KOIRA)
  start(app, PICKED)
  const picture = page.locator('[data-picture]')
  await openReview(page, app.url)
  await expect(prompt(page)).toBeVisible()
  await expect(picture).toHaveCount(0)
  await reveal(page)
  // It came in ahead, so it is there at once, with no gap that fills later.
  await expect(picture.locator('svg')).toBeVisible({ timeout: 500 })
  await expect(picture).toHaveAttribute('aria-hidden', 'true')
  await clean(page, 'an answer with a picture')

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const [text, box] = [await answer(page).boundingBox(), await picture.boundingBox()]
  expect(box?.width).toBe(96)
  expect((text?.x ?? 0) + (text?.width ?? 0)).toBeLessThanOrEqual(box?.x ?? 0)
  await clean(page, 'an answer with a picture on a phone')
})

test('REQ-029 the page of a word has its picture, in the colours of the theme', async ({ page, part }) => {
  const app = await part(KOIRA)
  await gotoReady(page, `${app.url}/words?tab=all`)
  await page.getByRole('link', { name: /koira/ }).first().click()
  const shape = page.locator('[data-picture=koira] svg [fill^="var(--pic-"]').first()
  await expect(shape).toBeVisible()
  const colour = () => shape.evaluate((e) => getComputedStyle(e).fill)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const light = await colour()
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  expect(await colour()).not.toBe(light)
  expect(light).toMatch(/^rgb/)
  await clean(page, 'a word with a picture')
})

const HUIVI: Part = { items: [{ find: (n) => n.key === 'fi.foundations.huivi', cards: (c) => c.prompt.picture !== undefined }] }

test('REQ-029 a picture can be the question: it is described without the word, and is not shown twice', async ({ page, part }) => {
  const app = await part(HUIVI)
  start(app, PICKED)
  await openReview(page, app.url)
  const picture = page.getByRole('img', { name: 'a scarf' })
  await expect(picture.locator('svg')).toBeVisible()
  await expect(prompt(page)).toContainText('Name what the picture shows')
  // Nothing on the page says the word before it is written, not even where it cannot be seen.
  expect(await findAnywhere(page, ['huivi'])).toEqual([])
  await clean(page, 'a picture as the question')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(field(page)).toBeInViewport({ ratio: 1 })
  await clean(page, 'a picture as the question on a phone')

  await answerWith(page, 'huivi')
  await expect(answer(page)).toContainText('huivi')
  await expect(page.locator('[data-picture]')).toHaveCount(1)
  await clean(page, 'the answer to a picture')
})

test('REQ-029 a picture that cannot be loaded leaves its description, so the card can still be answered', async ({ page, part }) => {
  const app = await part(HUIVI)
  start(app, PICKED)
  await page.route(/huivi/, (route) => route.abort())
  await openReview(page, app.url)
  await expect(prompt(page)).toContainText('a scarf')
  await expect(page.getByRole('img', { name: 'a scarf' })).toHaveCount(0)
})
