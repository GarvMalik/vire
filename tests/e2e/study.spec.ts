/** Whole sessions: by keyboard, by touch, answer checking and undo. */
import { answer, answerWith, drawer, expect, field, finished, grades, gradeSaved, logs, openReview, prompt, query, reveal, schedule, test, undoButton } from './helpers'

test('REQ-017 REQ-018 a whole session from the keyboard', async ({ page, app }) => {
  await page.goto(app.url)
  await expect(page.getByText('12 to review')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(field(page)).toBeFocused()

  // Every character belongs to the field while typing.
  await page.keyboard.type('1234zen?[ äöåÄÖ')
  await expect(field(page)).toHaveValue('1234zen?[ äöåÄÖ')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  await answerWith(page, 'pöydällä')
  await expect(answer(page)).toBeFocused()
  await expect(answer(page)).toContainText('Matches')
  await expect(grades(page)).toBeVisible()

  // Only the top layer hears shortcuts.
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
  for (const key of ['1', '3', 'z', 'e', 'n']) await page.keyboard.press(key)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(answer(page)).toBeFocused()
  expect(logs(app.dir)).toHaveLength(0)

  let count = 0
  while (!(await finished(page).isVisible())) {
    if (!(await grades(page).isVisible())) await reveal(page)
    await gradeSaved(page, '4')
    count++
    expect(count).toBeLessThanOrEqual(12)
  }
  expect(logs(app.dir).map((l) => l.rating)).toEqual(Array(12).fill(4))
  await expect(page.getByText('12 reviews done.')).toBeVisible()
})

test('REQ-017 REQ-025 a whole session by touch at 390px', async ({ browser, app }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto(app.url)
  await page.getByRole('link', { name: 'Start' }).tap()
  for (let i = 0; i < 24; i++) {
    await page.getByRole('button', { name: 'Show answer' }).tap()
    await grades(page).getByRole('button', { name: /^Good/ }).tap()
    await expect(undoButton(page)).toBeVisible()
  }
  await expect(finished(page)).toBeVisible()
  await undoButton(page).tap()
  await expect(page.getByText('Grade undone.')).toBeVisible()
  expect(logs(app.dir).filter((l) => l.undone)).toHaveLength(1)
  await page.getByRole('link', { name: 'Leave review' }).tap()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await context.close()
})

test('REQ-001 REQ-002 undo steps back to the start and restores every card exactly', async ({ page, app }) => {
  await openReview(page, app.url)
  const before = schedule(app.dir)
  const first = await prompt(page).innerText()
  const keys = ['1', '3', '2', '4', '3', '1', '4', '3'] as const
  for (const key of keys) {
    await reveal(page)
    await gradeSaved(page, key)
  }
  expect(query<{ bad: number }>(app.dir, 'SELECT count(*) AS bad FROM cards c WHERE reps <> (SELECT count(*) FROM review_logs WHERE card_id = c.id)')[0]?.bad).toBe(0)

  // Undo survives a reload.
  await page.reload()
  for (let left = keys.length - 1; left >= 0; left--) {
    const undone = page.waitForResponse((r) => (r.request().postData() ?? '').includes('attemptId'))
    await undoButton(page).click()
    await undone
    await expect.poll(() => logs(app.dir).filter((l) => !l.undone).length).toBe(left)
    await expect(page.getByText('Grade undone.')).toBeVisible()
  }
  await expect(undoButton(page)).toHaveCount(0)
  expect(await prompt(page).innerText()).toBe(first)
  expect(schedule(app.dir)).toEqual(before)
  expect(logs(app.dir)).toHaveLength(keys.length)
})

test('REQ-007 REQ-010 a wrong typed answer saves Again and opens the drawer, which is the only layer that hears keys', async ({ page, app }) => {
  await openReview(page, app.url)
  await answerWith(page, 'pöydässä')
  await expect(drawer(page)).toBeVisible()
  await expect(drawer(page).getByRole('region', { name: 'What was expected' })).toBeFocused()
  await expect(drawer(page)).toContainText('This is the inessive')
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([[1, 0]])
  for (const key of ['?', 'e', 'n', 'd', 'r', '[', 'Space']) await page.keyboard.press(key)
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(drawer(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toHaveCount(0)
  expect(logs(app.dir)).toHaveLength(1)
})

test('REQ-010 listed answers, near misses and Unicode', async ({ page, app }) => {
  await openReview(page, app.url)
  await expect(prompt(page)).toContainText('Kirja on')
  for (const typed of ['  PÖYDÄLLÄ. ', 'po\u0308yda\u0308lla\u0308']) {
    await answerWith(page, typed)
    await expect(answer(page)).toContainText('Matches')
    expect(logs(app.dir)).toHaveLength(0)
    await page.reload()
  }
  const tries: [string, RegExp][] = [
    ['pöydälla', /Only the dots differ/],
    ['pöytällä', /Expected/],
    ['pöydässä', /This is the inessive/],
  ]
  for (const [typed, seen] of tries) {
    await answerWith(page, typed)
    await expect(drawer(page)).toContainText(seen)
    // Undo brings the same card back for the next try.
    await page.keyboard.press('z')
    await expect(page.getByText('Grade undone.')).toBeVisible()
    await expect(prompt(page)).toContainText('Kirja on')
  }
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual(tries.map(() => [1, 1]))
})
