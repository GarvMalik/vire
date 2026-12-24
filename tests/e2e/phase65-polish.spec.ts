import { expect, gotoReady, test } from './helpers'

test('REQ-6501..6506 search clear target size, PWA manifest, dynamic theme-color, and sticky settings save bar', async ({ page, app }) => {
  // 1. PWA manifest returns 200 OK valid JSON.
  const manifestRes = await page.request.get(`${app.url}/manifest.webmanifest`)
  expect(manifestRes.status()).toBe(200)
  const manifest = (await manifestRes.json()) as { name: string; icons: { src: string }[] }
  expect(manifest.name).toBe('Vire')
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2)

  // 2. Search clear button on /words meets >= 28x28px desktop and >= 44x44px mobile targets and restores focus.
  await page.setViewportSize({ width: 1440, height: 900 })
  await gotoReady(page, `${app.url}/words`)
  const search = page.getByRole('searchbox', { name: 'Search' })
  await search.fill('talo')
  const clearDesktop = page.getByRole('button', { name: 'Clear search' })
  await expect(clearDesktop).toBeVisible()
  const deskBox = await clearDesktop.boundingBox()
  expect(deskBox?.width ?? 0).toBeGreaterThanOrEqual(28)
  expect(deskBox?.height ?? 0).toBeGreaterThanOrEqual(28)
  await clearDesktop.click()
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await search.fill('vesi')
  const clearMobile = page.getByRole('button', { name: 'Clear search' })
  await expect(clearMobile).toBeVisible()
  const mobBox = await clearMobile.boundingBox()
  expect(mobBox?.width ?? 0).toBeGreaterThanOrEqual(44)
  expect(mobBox?.height ?? 0).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)

  // 3. /settings sticky dirty-state bar, max interval, voice selector, Enter submit, and dynamic theme-color sync.
  await page.setViewportSize({ width: 1440, height: 900 })
  await gotoReady(page, `${app.url}/settings`)
  const lightMeta = await page.locator('meta[name="theme-color"]').getAttribute('content')
  expect(lightMeta).toBeTruthy()

  await page.getByLabel('Theme').selectOption('dark')
  await page.getByLabel('Maximum interval (days)').fill('730')
  await page.getByLabel('Azure Finnish voice').selectOption('fi-FI-HarriNeural')
  await expect(page.getByText('Unsaved study or voice changes.')).toBeVisible()

  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByLabel('Maximum interval (days)')).toHaveValue('365')
  await expect(page.getByLabel('Azure Finnish voice')).toHaveValue('fi-FI-NooraNeural')

  await page.getByLabel('Theme').selectOption('dark')
  await page.getByLabel('Maximum interval (days)').fill('730')
  await page.getByLabel('Azure Finnish voice').selectOption('fi-FI-SelmaNeural')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()

  const darkMeta = await page.locator('meta[name="theme-color"]').getAttribute('content')
  expect(darkMeta).toBeTruthy()
  expect(darkMeta).not.toBe(lightMeta)

  await gotoReady(page, `${app.url}/settings`)
  await expect(page.getByLabel('Maximum interval (days)')).toHaveValue('730')
  await expect(page.getByLabel('Azure Finnish voice')).toHaveValue('fi-FI-SelmaNeural')
})
