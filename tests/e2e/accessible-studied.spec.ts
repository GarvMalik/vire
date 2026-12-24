/** REQ-025: the views of Phase 4 in both themes, with weeks of study in them. */
import { expect, drawer, grades, openReview, PICKED, pressUntil, prompt, choices, skip, start, test, answer, type Card } from './helpers'
import { clean } from './clean'

for (const colorScheme of ['light', 'dark'] as const) {
  test(`REQ-025 Today, Memory and the wizard: ${colorScheme}`, async ({ browser, lived }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    const url = lived.url
    await page.goto(url)
    await expect(page.getByRole('link', { name: /contrast drill/ })).toBeVisible()
    await expect(page.getByText(/keeps? slipping/)).toBeVisible()
    await clean(page, 'Today with a drill and leeches')

    await page.goto(`${url}/memory`)
    await expect(page.getByRole('link', { name: 'Change how they ask' }).or(page.getByRole('link', { name: 'Change how it asks' }))).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Weakest areas' })).toBeVisible()
    for (const table of await page.locator('summary').all()) await table.click()
    await clean(page, 'Memory with its tables open')

    await page.goto(`${url}/leeches`)
    await expect(page.getByRole('list', { name: 'What to do with it' })).toBeVisible()
    await clean(page, 'wizard')
    for (const key of ['1', '2', '3', '4']) {
      await page.keyboard.press(key)
      await expect(page.getByRole('button', { name: /^Back/ })).toBeVisible()
      await clean(page, `wizard, choice ${key}`)
      await page.keyboard.press('Escape')
    }
    await context.close()
  })

  test(`REQ-025 settings and own chapters: ${colorScheme}`, async ({ browser, lived }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    const url = lived.url
    await page.goto(`${url}/settings?tab=memory`)
    await expect(page.getByText(/^At 0\.90, about/).first()).toBeVisible()
    await page.getByRole('button', { name: 'Fit personal weights' }).click()
    await expect(page.getByRole('table', { name: 'Current and fitted weights' })).toBeVisible({ timeout: 30_000 })
    await clean(page, 'settings with a fit')

    await page.goto(`${url}/settings?tab=data`)
    await page.getByLabel('File to import').setInputFiles({ name: 'words.csv', mimeType: 'text/csv', buffer: Buffer.from('front,back\nmajava,beaver\n,nothing\n') })
    await expect(page.getByRole('table', { name: 'The first rows of the file' })).toBeVisible()
    await clean(page, 'settings with an import preview')
    await page.getByRole('button', { name: /Older file backups/ }).click()
    await expect(page.getByRole('list', { name: 'Backups' })).toBeVisible()
    await page.getByRole('button', { name: /^Restore the copy/ }).first().click()
    await expect(page.getByRole('dialog', { name: 'Restore a backup' })).toBeVisible()
    await clean(page, 'restore')

    await page.goto(`${url}/finnish`)
    await page.getByRole('button', { name: 'Make a chapter' }).click()
    await clean(page, 'make a chapter')
    await page.getByRole('textbox', { name: 'Name' }).fill('Kolmivaihekilowattituntimittari ja muita pitkiä sanoja')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: /^Kolmivaihe/ })).toBeVisible()
    await clean(page, 'a chapter of one’s own, empty')
    await page.getByRole('button', { name: 'Add or take out items' }).click()
    await expect(page.getByRole('dialog').getByRole('listitem').first()).toBeVisible()
    await clean(page, 'items')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Contrast sets' }).click()
    await expect(page.getByRole('button', { name: 'Make a set' })).toBeVisible()
    await clean(page, 'contrast sets')
    await page.getByRole('button', { name: 'Make a set' }).click()
    await clean(page, 'make a set')
    await context.close()
  })

  test(`REQ-025 every mode before and after reveal, and its drawer: ${colorScheme}`, async ({ browser, part }) => {
    test.setTimeout(120_000)
    const only = (mode: Card['mode']) => ({ find: (n: { cards: Card[] }) => n.cards.some((c) => c.mode === mode), cards: (c: Card) => c.mode === mode })
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    for (const mode of ['register', 'listen', 'decide', 'upgrade'] as const) {
      const app = await part({ items: [only(mode)] })
      start(app, PICKED)
      await openReview(page, app.url)
      await expect(prompt(page)).toBeVisible()
      await clean(page, mode)
      if (mode === 'register' || mode === 'upgrade') await page.getByRole('button', { name: 'Show answer' }).click()
      else await page.keyboard.press('Space')
      await expect(answer(page)).toBeVisible()
      await clean(page, `${mode}, answer`)
      await pressUntil(page, '1', () => expect(drawer(page)).toBeVisible({ timeout: 100 }))
      await drawer(page).getByRole('button', { name: 'I’m unsure of the rule' }).click()
      await expect(drawer(page).getByText('Noted.')).toBeVisible()
      await clean(page, `${mode}, drawer`)
      if (mode === 'upgrade') await drawer(page).getByRole('button', { name: 'Next card' }).click()
      else await skip(page)
      await expect(drawer(page)).toHaveCount(0)
      await expect(grades(page).or(choices(page)).or(prompt(page)).first()).toBeVisible()
    }
    await context.close()
  })
}

test('REQ-008 REQ-025 the line about cards that keep slipping is on the finished screen, and its link works by touch', async ({ browser, lived }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await openReview(page, lived.url)
  for (let i = 0; (await prompt(page).count()) && i < 60; i++) {
    await page.getByRole('button', { name: 'Show answer' }).tap()
    await grades(page).getByRole('button', { name: /^Good/ }).tap()
    await expect(page.getByRole('button', { name: /^Undo/ })).toBeVisible()
  }
  await expect(page.getByText('Nothing left to review now.')).toBeVisible()
  await expect(page.getByText(/keeps? slipping/)).toBeVisible()
  await page.getByRole('link', { name: /^Change how/ }).tap()
  await expect(page.getByRole('heading', { level: 1, name: 'Cards that keep slipping' })).toBeVisible()
  await context.close()
})
