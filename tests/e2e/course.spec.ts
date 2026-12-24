import { expect, test } from './helpers'

/** Audit T3.9, A-02 and A-03. */
for (const back of ['the browser', 'the link'] as const) {
  test(`REQ-017 going back to the chapters with ${back} finds the one that was open`, async ({ page, course }) => {
    await page.goto(`${course.url}/finnish`)
    await page.getByRole('button', { name: 'Expand all' }).click()
    const chapter = page.getByRole('link', { name: /^Discourse particles/ })
    await chapter.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Discourse particles' })).toBeVisible()
    if (back === 'the browser') await page.goBack()
    else await page.getByRole('link', { name: 'Back', exact: true }).press('Enter')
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
  await expect(page.getByText('51 to 100 of 435')).toBeVisible()
  const item = page.getByRole('list', { name: 'Core vocabulary' }).getByRole('link').nth(30)
  const name = await item.innerText()
  await item.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Words')
  await page.goBack()
  await expect(item).toBeFocused()
  expect(await item.innerText()).toBe(name)
})

const PACKS = ['English precision, C1 to C2', 'Idioms with places and peoples', 'Say it at C1: plain and polished', 'British slang', 'American slang', 'Gen Z slang', 'Rare finds']

test('REQ-025 REQ-026 Decks holds the English packs, and Words only Finnish', async ({ page, course }) => {
  await page.goto(`${course.url}/decks`)
  await page.getByRole('button', { name: 'Expand all' }).click()
  for (const name of PACKS) await expect(page.getByRole('button', { name: new RegExp(`^Show words.*${name}`) })).toBeVisible()
  await page.getByRole('button', { name: /^Show words.*Gen Z slang/ }).press('Enter')
  await expect(page.getByRole('list', { name: 'Gen Z slang' }).getByRole('link')).toHaveCount(12)
  await page.getByRole('list', { name: 'Gen Z slang' }).getByRole('link', { name: /^rizz/ }).click()
  await expect(page).toHaveURL(/\/decks\/./)
  await expect(page.getByRole('navigation', { name: 'Main' }).locator('[aria-current=page]')).toHaveAccessibleName('Decks')

  await page.goto(`${course.url}/words`)
  await expect(page.getByRole('button', { name: /^Show words/ }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /^Show words.*(slang|English)/ })).toHaveCount(0)
  await page.getByRole('tab', { name: 'All words' }).click()
  await page.getByLabel('Search').fill('gobsmacked')
  await expect(page.getByText('Nothing matches “gobsmacked”.')).toBeVisible()
})

test('REQ-025 an old address of the English section leads to Decks', async ({ page, course }) => {
  await page.goto(`${course.url}/decks?tab=all`)
  await page.getByRole('list', { name: 'Decks' }).getByRole('link').first().click()
  await expect(page).toHaveURL(/\/decks\/./)
  const item = page.url()
  // Before the item is there, the heading is the one of the list and then “Item”.
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(/^(Decks|Item)$/)
  const name = await page.getByRole('heading', { level: 1 }).innerText()
  await page.goto(item.replace('/decks/', '/english/'))
  await expect(page).toHaveURL(item)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
  await page.goto(`${course.url}/english`)
  await expect(page).toHaveURL(/\/decks$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Decks')
})

test('REQ-025 every page outside the main navigation has a way back, to where the user came from', async ({ page, course }) => {
  const back = page.getByRole('link', { name: 'Back', exact: true })
  const heading = page.getByRole('heading', { level: 1 })
  // By an address there is nowhere to go back to, so it leads to the page above.
  for (const [path, above] of [['/settings', 'Today'], ['/capture', 'Today'], ['/words/doubtful', 'Words'], ['/leeches', 'Memory'], ['/no-such-page', 'Today']] as const) {
    const fresh = await page.context().newPage()
    await fresh.goto(`${course.url}${path}`)
    await fresh.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(fresh.getByRole('heading', { level: 1 }), path).toHaveText(above)
    await fresh.close()
  }
  for (const path of ['/', '/finnish', '/words', '/decks', '/memory']) {
    await page.goto(`${course.url}${path}`)
    await expect(heading).toBeVisible()
    await expect(back, path).toHaveCount(0)
  }

  // From Memory to Settings and back is Memory, not the page above Settings.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click()
  await expect(heading).toHaveText('Settings')
  await back.click()
  await expect(heading).toHaveText('Memory')
})

test('REQ-025 the way back from an item leads to its pack, and from the pack to its row', async ({ page, course }) => {
  await page.goto(`${course.url}/decks`)
  const open = page.getByRole('button', { name: /^(Show|Hide) words.*British slang/ })
  await open.click()
  const item = page.getByRole('list', { name: 'British slang' }).getByRole('link').first()
  await item.click()
  await page.getByRole('link', { name: 'Back', exact: true }).click()
  await expect(item).toBeFocused()
  const packs = page.getByRole('button', { name: 'Back to packs' })
  await packs.click()
  await expect(open).toBeFocused()
  await expect(open).toBeInViewport({ ratio: 1 })
  await expect(packs).toHaveCount(0)
  await open.click()
  await expect(packs).toBeInViewport({ ratio: 1 })
})
