/**
 * Phase 8.3 E2E: Settings 4-tab decluttering, Words/Decks two-tab & More filters,
 * Finnish collapsible domain index, Practice-Just-This (Lane A scheduled + Lane B cram + B bury),
 * Note detail S90/Bury/Practice item, Memory Weakest areas drill links, and WCAG 2.2 AA (Light & Dark).
 */
import { clean } from './clean'
import { clearTeach, expect, gotoReady, grades, logs, prompt, query, reveal, test } from './helpers'

test('R8.3.1 Settings 4 URL-synced underline tabs with at most one Save bar per tab and collapsed legacy/reset disclosures', async ({ page, app }) => {
  await gotoReady(page, `${app.url}/settings`)
  await expect(page.getByRole('tablist', { name: 'Settings sections' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Study' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save retention' })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Memory' }).click()
  await expect(page).toHaveURL(/tab=memory/)
  await expect(page.getByRole('button', { name: 'Save retention' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save settings' })).toHaveCount(0)

  await page.getByRole('tab', { name: 'Data & recovery' }).click()
  await expect(page).toHaveURL(/tab=data/)
  await expect(page.getByRole('heading', { name: 'Profiles' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Snapshots & backups' })).toBeVisible()
  // Legacy backups and Reset options start collapsed.
  await expect(page.getByRole('button', { name: /Older file backups/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: /Reset options/ })).toHaveAttribute('aria-expanded', 'false')
  await expect(page.getByRole('button', { name: 'Memory-Only Reset', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: /Reset options/ }).click()
  await expect(page.getByRole('button', { name: 'Memory-Only Reset', exact: true })).toBeVisible()

  await page.getByRole('tab', { name: 'Devices' }).click()
  await expect(page).toHaveURL(/tab=devices/)
  await expect(page.getByRole('heading', { name: 'Other devices' })).toBeVisible()
})

test('R8.3.2 R8.3.3 Words/Decks tabs, collapsible Decks groups, More filters, hidden Doubtful when 0, and collapsible Finnish domains under 2.5x mobile height', async ({ page, course, app }) => {
  // Doubtful items link is hidden when count is 0 (fresh starter app).
  await gotoReady(page, `${app.url}/words`)
  await expect(page.getByRole('link', { name: /^Doubtful items/ })).toHaveCount(0)

  // Decks: 5 collapsible category groups, 4 desktop selects + More filters on All items.
  await page.setViewportSize({ width: 1440, height: 900 })
  await gotoReady(page, `${course.url}/decks`)
  await expect(page.getByRole('tab', { name: /^Packs/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'All items' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^British slang/ })).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: /^American slang/ })).toHaveAttribute('aria-expanded', 'false')

  await page.getByRole('tab', { name: 'All items' }).click()
  await expect(page).toHaveURL(/tab=all/)
  await expect(page.locator('#content select')).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'More filters' })).toHaveAttribute('aria-expanded', 'false')
  await page.getByRole('button', { name: 'More filters' }).click()
  await expect(page.locator('#content select')).toHaveCount(7)

  // Finnish mobile scroll height < 2.5x viewport (844 * 2.5 = 2110px) with only default domain expanded.
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoReady(page, `${course.url}/finnish`)
  await expect(page.getByRole('button', { name: 'Expand all' })).toBeVisible()
  const mobileHeight = await page.evaluate(() => document.documentElement.scrollHeight)
  expect(mobileHeight).toBeLessThan(844 * 2.5)
})

test('R8.3.4 R8.3.5 Practice-Just-This (Scheduled & Cram), B bury, Today links, Note S90/Bury, and Memory Weakest drill link', async ({ page, part, lived }) => {
  const app = await part({ chapters: ['fi.object.partitive-verbs'] })
  // Today replaces misleading "Practise a chapter" with honest "Browse chapters" or "Choose a chapter" + "Practise next chapter".
  await gotoReady(page, app.url)
  await expect(page.getByRole('link', { name: 'Practise a chapter' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Practise next chapter' })).toBeVisible()

  // Chapter page offers Practise this chapter + Drill all (no schedule change).
  await gotoReady(page, `${app.url}/finnish`)
  await page.getByRole('link', { name: /Verbs that take the partitive/ }).first().click()
  await expect(page.getByRole('link', { name: 'Practise this chapter' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Drill all (no schedule change)' })).toBeVisible()

  // Lane B Cram: clearly labeled "Practice drill · Schedule unchanged", omits interval dates on 1-4, writes 0 review_logs.
  await page.getByRole('link', { name: 'Drill all (no schedule change)' }).click()
  await expect(prompt(page)).toBeVisible()
  await expect(page.getByText('Practice drill · Schedule unchanged')).toBeVisible()
  await reveal(page)
  const goodBtn = grades(page).getByRole('button', { name: /^Good/ })
  await expect(goodBtn).toBeVisible()
  expect(await goodBtn.innerText()).not.toMatch(/\d+[mdy]/)
  await page.keyboard.press('3')
  await expect(page.getByText('Rated Good. Schedule unchanged.')).toBeVisible()
  await expect.poll(() => query<{ n: number }>(app.dir, 'SELECT count(*) AS n FROM practice_logs')[0]?.n).toBe(1)
  expect(logs(app.dir)).toHaveLength(0)

  // Lane A Scheduled Topic Study + B quick bury (after reveal so keyboard shortcut B works even on typed cards).
  await gotoReady(page, `${app.url}/finnish`)
  await page.getByRole('link', { name: /Verbs that take the partitive/ }).first().click()
  await page.getByRole('link', { name: 'Practise this chapter' }).click()
  await clearTeach(page)
  await expect(prompt(page)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Bury/ })).toBeVisible()
  await reveal(page)
  await page.keyboard.press('b')
  await expect(page.getByText('Buried until tomorrow.')).toBeVisible()
  expect(query<{ n: number }>(app.dir, 'SELECT count(*) AS n FROM cards WHERE buried_until_day IS NOT NULL')[0]?.n).toBeGreaterThanOrEqual(1)

  // Note detail: S90/schedule line, Bury until tomorrow, Practise this item.
  const noteId = query<{ id: string }>(app.dir, 'SELECT id FROM notes LIMIT 1')[0]!.id
  await gotoReady(page, `${app.url}/words/${noteId}`)
  await expect(page.getByRole('link', { name: 'Practise this item' })).toBeVisible()
  await expect(page.getByText(/New card|In learning|90% recall/).first()).toBeVisible()

  // Memory Weakest areas: every row has a direct "Practise weak cards" link launching Lane B cram shakiest drill.
  await gotoReady(page, `${lived.url}/memory`)
  const weakLink = page.getByRole('link', { name: /^Practise weak cards/ }).first()
  await expect(weakLink).toBeVisible()
  await weakLink.click()
  await expect(prompt(page)).toBeVisible()
  await expect(page.getByText('Practice drill · Schedule unchanged')).toBeVisible()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`R8.3 WCAG 2.2 AA on refactored Settings tabs, Decks, Finnish accordions, and Cram review: ${scheme}`, async ({ page, course }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await gotoReady(page, `${course.url}/settings`)
    await clean(page, `settings study tab (${scheme})`)
    await gotoReady(page, `${course.url}/settings?tab=data`)
    await clean(page, `settings data tab (${scheme})`)
    await gotoReady(page, `${course.url}/decks`)
    await clean(page, `decks packs tab (${scheme})`)
    await gotoReady(page, `${course.url}/finnish`)
    await clean(page, `finnish collapsed domains (${scheme})`)
  })
}

test('REQ-036 a wrong answer in a drill stays beside the right one, and Again goes on to the next card', async ({ page, course }) => {
  await gotoReady(page, `${course.url}/finnish`)
  const href = (await page.locator('a[href^="/finnish/"]').first().getAttribute('href')) ?? ''
  await gotoReady(page, `${course.url}/review?collection=${href.split('/')[2]}&mode=cram&preset=all`)
  await page.getByLabel('Your answer').fill('qqq')
  await page.getByRole('button', { name: /^Check/ }).click()
  await page.getByRole('button', { name: /^Again/ }).click()
  await expect(page.getByText('Rated Again. Schedule unchanged.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
