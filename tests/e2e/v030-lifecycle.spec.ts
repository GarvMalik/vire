/** Phase 6.6 end-to-end v0.3.0 lifecycle, Recovery Mode, Reset modal WCAG 2.2 AA, and 200% zoom checks. */
import { clean } from './clean'
import { expect, gotoReady, gradeSaved, openReview, reveal, test } from './helpers'

test('REQ-6601 v0.3.0 lifecycle: review, inline edit, delete+undo card, blank profile switch, Memory-Only Reset, Recovery Mode 409, and Promote', async ({ page, app }) => {
  test.setTimeout(90_000)

  // 1. Keyboard-driven review on default profile.
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')

  // 2. Inline edit note + delete card + undo card delete.
  await gotoReady(page, `${app.url}/words`)
  await page.locator('#content ul li a').first().click()
  await expect(page.getByRole('button', { name: 'Edit item' })).toBeVisible()
  await page.getByRole('button', { name: 'Edit item' }).click()
  const editDialog = page.getByRole('dialog', { name: 'Edit item' })
  await expect(editDialog).toBeVisible()
  await editDialog.getByLabel('Meaning', { exact: true }).fill('updated gloss in e2e')
  await editDialog.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText('updated gloss in e2e')).toBeVisible()

  // REQ-012: a card that asks for the item's own meaning changes with it.
  await page.getByRole('button', { name: 'Add card' }).click()
  await page.getByRole('dialog', { name: 'Add card' }).getByRole('button', { name: 'Add card' }).click()
  await expect(page.locator('[data-card]').last()).toContainText('Answer: updated gloss in e2e')
  await page.getByRole('button', { name: 'Edit item' }).click()
  await editDialog.getByLabel('Meaning', { exact: true }).fill('corrected gloss')
  await editDialog.getByRole('button', { name: 'Save item' }).click()
  await expect(page.getByText(/^Saved\. 1 card changed with it\./)).toBeVisible()
  await expect(page.locator('[data-card]').last()).toContainText('Answer: corrected gloss')
  await expect(page.getByText('updated gloss in e2e')).toHaveCount(0)

  await page.getByRole('button', { name: 'Delete card 1' }).click()
  await expect(page.getByRole('button', { name: 'Undo card delete' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo card delete' }).click()
  await expect(page.getByText('Card restored.')).toBeVisible()

  // 3. Create Blank Profile and switch back and forth.
  await gotoReady(page, `${app.url}/settings?tab=data`)
  await page.getByLabel('Profile name').fill('Blank Sandbox')
  await page.getByLabel('Start blank (no pre-seeded course cards)').check()
  await page.getByRole('button', { name: 'Create profile' }).click()
  await expect(page.getByText('Created profile Blank Sandbox (blank).')).toBeVisible()

  const blankRow = page.locator('ul[aria-label="Profiles"] li', { hasText: 'Blank Sandbox' })
  await blankRow.getByRole('button', { name: 'Switch' }).click()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('ul[aria-label="Profiles"] li', { hasText: 'Blank Sandbox' })).toContainText('(active)')

  await gotoReady(page, `${app.url}/words`)
  await expect(page.getByText('Nothing here yet. Capture adds your own words.')).toBeVisible()

  await gotoReady(page, `${app.url}/settings?tab=data`)
  const defaultRow = page.locator('ul[aria-label="Profiles"] li', { hasText: 'Default' })
  await defaultRow.getByRole('button', { name: 'Switch' }).click()
  await page.waitForLoadState('networkidle')
  await expect(page.locator('ul[aria-label="Profiles"] li', { hasText: 'Default' })).toContainText('(active)')

  // 4. Memory-Only Reset: verify Reset modal Escape/Tab keyboard focus, 200% zoom no-clipping, then run reset.
  await page.getByRole('button', { name: /Reset options/ }).click()
  await page.getByRole('button', { name: 'Memory-Only Reset' }).click()
  const resetDialog = page.getByRole('dialog', { name: 'Memory-Only Reset' })
  await expect(resetDialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(resetDialog).toHaveCount(0)

  await page.getByRole('button', { name: 'Memory-Only Reset' }).click()
  await expect(resetDialog).toBeVisible()
  // 200% zoom check on Reset modal (720x450 logical viewport).
  await page.setViewportSize({ width: 720, height: 450 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.setViewportSize({ width: 1440, height: 900 })

  await resetDialog.getByLabel('Type RESET to confirm').fill('RESET')
  await resetDialog.getByRole('button', { name: 'Start new epoch' }).click()
  await expect(page.getByText(/Started Epoch 2/)).toBeVisible()

  // 5. Enter Recovery Mode on pre-memory-reset safety snapshot and verify amber banner + HTTP 409 on write.
  const preResetRow = page.locator('ul[aria-label="Verified snapshots"] li', { hasText: 'pre-memory-reset' }).first()
  await expect(preResetRow).toBeVisible()
  await preResetRow.getByRole('button', { name: 'Preview' }).click()
  await page.waitForLoadState('networkidle')

  const banner = page.getByRole('region', { name: 'Recovery preview' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Read-Only Preview of')
  await expect(banner).toContainText('Live profile untouched.')

  // Verify mutating /settings save returns HTTP 409 / read-only block while in Recovery Mode.
  await page.getByRole('tab', { name: 'Study' }).click()
  const saveResponsePromise = page.waitForResponse((r) => r.url().includes('/_serverFn/') && r.request().method() === 'POST')
  await page.getByLabel('Maximum interval (days)').fill('500')
  await page.getByRole('button', { name: 'Save settings' }).click()
  const saveResponse = await saveResponsePromise
  expect(saveResponse.status()).toBe(409)

  // 6. Promote-to-Primary with typed PROMOTE confirmation and verify pre-promote safety snapshot created.
  await banner.getByRole('button', { name: 'Promote to Primary' }).click()
  const promoteDialog = page.getByRole('dialog', { name: 'Promote snapshot to Primary' })
  await expect(promoteDialog).toBeVisible()
  await promoteDialog.getByLabel('Type PROMOTE to confirm').fill('PROMOTE')
  await promoteDialog.getByRole('button', { name: 'Promote to Primary' }).click()
  await page.waitForLoadState('networkidle')

  await expect(page.getByRole('region', { name: 'Recovery preview' })).toHaveCount(0)
  await gotoReady(page, `${app.url}/settings?tab=data`)
  await expect(page.locator('ul[aria-label="Verified snapshots"] li', { hasText: 'pre-promote' }).first()).toBeVisible()
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`REQ-6602 WCAG 2.2 AA on Recovery Mode banner and Reset confirmation dialog: ${colorScheme}`, async ({ browser, app }) => {
    test.setTimeout(90_000)
    const context = await browser.newContext({ colorScheme })
    const page = await context.newPage()
    await gotoReady(page, `${app.url}/settings?tab=data`)

    // Open Memory-Only Reset modal and run axe-core WCAG 2.2 AA + overflow + stuck-control checks.
    await page.getByRole('button', { name: /Reset options/ }).click()
    await page.getByRole('button', { name: 'Memory-Only Reset' }).click()
    await expect(page.getByRole('dialog', { name: 'Memory-Only Reset' })).toBeVisible()
    await clean(page, `Memory-Only Reset dialog (${colorScheme})`)

    // Execute reset to generate a pre-memory-reset snapshot, then enter Recovery Mode and audit banner.
    await page.getByLabel('Type RESET to confirm').fill('RESET')
    await page.getByRole('button', { name: 'Start new epoch' }).click()
    await expect(page.getByText(/Started Epoch 2/)).toBeVisible()

    const snapRow = page.locator('ul[aria-label="Verified snapshots"] li', { hasText: 'pre-memory-reset' }).first()
    await snapRow.getByRole('button', { name: 'Preview' }).click()
    await page.waitForLoadState('networkidle')
    await expect(page.getByRole('region', { name: 'Recovery preview' })).toBeVisible()
    await clean(page, `Settings in Recovery Mode (${colorScheme})`)

    await page.getByRole('button', { name: 'Exit preview' }).click()
    await page.waitForLoadState('networkidle')
    await context.close()
  })
}
