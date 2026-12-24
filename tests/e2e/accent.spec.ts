/** R7.1.7: the region of an English item reaches the voice, on its page and in a review. */
import type { Page } from '@playwright/test'
import { expect, gotoReady, openReview, PICKED, reveal, start, test } from './helpers'

/** What was asked of the voice, which is not let through: a test must not wait for a real one. */
async function asked(page: Page) {
  const all: string[] = []
  await page.route(/\/_serverFn\//, (route) => {
    const body = route.request().postData() ?? ''
    if (!body.includes('"rate"')) return route.continue()
    all.push(body)
    return route.abort()
  })
  return all
}

for (const [region, key] of [['american', 'en.slang-american.'], ['british', 'en.slang-british.']] as const) {
  test(`R7.1.7 REQ-011 an item from ${region} slang is read in its own accent`, async ({ page, part }) => {
    const app = await part({ items: [{ find: (n) => n.key.startsWith(key) && n.detail.region === region, cards: (c) => c.mode === 'flip' || c.mode === 'typed' }] })
    start(app, `${PICKED}, English`)
    const heard = await asked(page)
    await gotoReady(page, `${app.url}/decks`)
    await page.getByRole('button', { name: /^Show words/ }).click()
    await page.getByRole('list', { name: `${PICKED}, English` }).getByRole('link').first().click()
    await page.getByRole('button', { name: 'Play the word', exact: true }).click()
    await expect.poll(() => heard.length).toBe(1)
    expect(heard[0]).toContain(`"${region}"`)

    await openReview(page, app.url)
    await reveal(page)
    await page.keyboard.press('a')
    await expect.poll(() => heard.length).toBe(2)
    expect(heard[1]).toContain(`"${region}"`)
  })
}
