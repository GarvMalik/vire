import { expect, test } from './helpers'

/** Audit T3.9, A-02 and A-03. */
for (const back of ['the browser', 'the link'] as const) {
  test(`REQ-017 going back to the chapters with ${back} finds the one that was open`, async ({ page, course }) => {
    await page.goto(`${course.url}/finnish`)
    const chapter = page.getByRole('link', { name: /^Discourse particles/ })
    await chapter.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Discourse particles' })).toBeVisible()
    if (back === 'the browser') await page.goBack()
    else await page.getByRole('link', { name: 'All chapters' }).press('Enter')
    await expect(chapter).toBeFocused()
    await expect(chapter).toBeInViewport({ ratio: 1 })
  })
}

test('REQ-012 Show words goes to the words, and an item is found again on the same page of the list', async ({ page, course }) => {
  await page.goto(`${course.url}/words`)
  await page.getByRole('button', { name: /^Show words.*Core vocabulary/ }).press('Enter')
  const heading = page.getByRole('heading', { level: 2, name: 'Core vocabulary' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()

  await page.getByRole('button', { name: 'Next' }).press('Enter')
  await expect(page.getByText('51 to 100 of 400')).toBeVisible()
  const item = page.getByRole('list', { name: 'Core vocabulary' }).getByRole('link').nth(30)
  const name = await item.innerText()
  await item.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Words')
  await page.goBack()
  await expect(item).toBeFocused()
  expect(await item.innerText()).toBe(name)
})

test('REQ-025 an English item stands under English', async ({ page, course }) => {
  await page.goto(`${course.url}/english`)
  await page.getByRole('list', { name: 'English' }).getByRole('link').first().click()
  await expect(page).toHaveURL(/\/english\/./)
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('[aria-current=page]')).toHaveAccessibleName('English')
})
