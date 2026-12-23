/** Ways to lose a review: a killed server, lost replies, two tabs, leaving early, a missing database. */
import { execFileSync } from 'node:child_process'
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, field, grades, gradeSaved, isGrade, isUndo, logs, openReview, prompt, query, reveal, test, undoButton } from './helpers'

const again = 'Try again'
const functions = /\/_serverFn\//

test('REQ-001 a server killed in mid-grade loses nothing and saves nothing twice', async ({ page, app }) => {
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  for (const wait of [0, 4, 8]) {
    await reveal(page)
    const sent = page.waitForRequest(isGrade)
    await page.keyboard.press('3')
    const body = (await sent).postData() ?? ''
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    await app.stop('SIGKILL')
    await app.start()
    await expect(page.getByRole('button', { name: again }).or(undoButton(page))).toBeVisible()
    if (await page.getByRole('button', { name: again }).isVisible()) await page.getByRole('button', { name: again }).click()
    await expect(undoButton(page)).toBeVisible()
    expect(logs(app.dir).filter((l) => body.includes(l.attempt))).toHaveLength(1)
  }
  expect(logs(app.dir)).toHaveLength(4)
})

test('REQ-001 a lost reply: the same grade is sent again and counts once', async ({ page, app }) => {
  let lost = false
  await page.route(functions, async (route) => {
    if (isGrade(route.request()) && !lost) {
      lost = true
      await route.fetch()
      return route.abort()
    }
    return route.continue()
  })
  await openReview(page, app.url)
  await reveal(page)
  await page.keyboard.press('3')
  await expect(page.getByRole('status')).toContainText('Good is not saved yet')
  await page.keyboard.press('1')
  await page.getByRole('button', { name: again }).click()
  await expect(undoButton(page)).toBeVisible()
  expect(logs(app.dir).map((l) => l.rating)).toEqual([3])
})

test('REQ-001 a grade given during a save waits, and goes to that card only', async ({ page, app }) => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  let first = true
  await page.route(functions, async (route) => {
    if (isGrade(route.request()) && first) {
      first = false
      await held
    }
    return route.continue()
  })
  await openReview(page, app.url)
  await reveal(page)
  await page.keyboard.press('3')
  await reveal(page)
  const second = await prompt(page).innerText()
  await page.keyboard.press('2')
  await page.keyboard.press('4')
  await expect(page.getByRole('status')).toContainText('Easy chosen')
  expect(await prompt(page).innerText()).toBe(second)
  release()
  await expect(prompt(page)).not.toHaveText(second)
  await expect(undoButton(page)).toBeVisible()
  const saved = logs(app.dir)
  expect(saved.map((l) => l.rating)).toEqual([3, 4])
  expect(new Set(saved.map((l) => l.card)).size).toBe(2)
})

test('REQ-001 a waiting grade is dropped when the first one fails', async ({ page, app }) => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  let first = true
  await page.route(functions, async (route) => {
    if (isGrade(route.request()) && first) {
      first = false
      await held
      return route.abort()
    }
    return route.continue()
  })
  await openReview(page, app.url)
  const one = await prompt(page).innerText()
  await reveal(page)
  await page.keyboard.press('3')
  await reveal(page)
  await page.keyboard.press('4')
  release()
  await expect(page.getByRole('button', { name: again })).toBeVisible()
  expect(await prompt(page).innerText()).toBe(one)
  await page.getByRole('button', { name: again }).click()
  await expect(undoButton(page)).toBeVisible()
  await expect(grades(page)).toHaveCount(0)
  expect(logs(app.dir).map((l) => l.rating)).toEqual([3])
})

test('REQ-002 an undo whose reply is lost takes back one grade only', async ({ page, app }) => {
  let lost = false
  await page.route(functions, async (route) => {
    if (isUndo(route.request()) && !lost) {
      lost = true
      await route.fetch()
      return route.abort()
    }
    return route.continue()
  })
  await openReview(page, app.url)
  for (const key of ['3', '4'] as const) {
    await reveal(page)
    await gradeSaved(page, key)
  }
  await undoButton(page).click()
  await page.getByRole('button', { name: again }).click()
  await expect(page.getByText('Grade undone.')).toBeVisible()
  expect(logs(app.dir).map((l) => l.undone)).toEqual([0, 1])
})

test('REQ-002 two tabs: one grade per card, and a stale undo is refused', async ({ page, context, app }) => {
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await openReview(tab, app.url)
    await reveal(tab)
  }
  await gradeSaved(page, '3')
  await other.keyboard.press('1')
  await expect(other.getByRole('status')).toContainText('The grade was not saved')
  expect(logs(app.dir).map((l) => l.rating)).toEqual([3])

  await reveal(page)
  await gradeSaved(page, '4')
  await undoButton(other).click()
  await expect(other.getByRole('status')).toContainText('Nothing was undone')
  expect(logs(app.dir).every((l) => !l.undone)).toBe(true)
})

test('REQ-001 leaving while a grade fails to save says so', async ({ page, app }) => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  await page.route(functions, async (route) => {
    if (!isGrade(route.request())) return route.continue()
    await held
    return route.abort()
  })
  await openReview(page, app.url)
  await reveal(page)
  await page.keyboard.press('3')
  await page.getByRole('link', { name: 'Leave review' }).click()
  const failed = page.waitForEvent('requestfailed', isGrade)
  release()
  await failed
  await expect(page.getByText(/not saved/i)).toBeVisible({ timeout: 2000 })
})

test('REQ-002 Back and reload wait for a grade that is not saved yet', async ({ page, app }) => {
  let release = () => {}
  const held = new Promise<void>((r) => (release = r))
  await page.route(functions, async (route) => {
    if (isGrade(route.request())) await held
    return route.continue()
  })
  const asked: string[] = []
  page.on('dialog', (dialog) => {
    asked.push(dialog.type())
    return dialog.dismiss()
  })
  await page.goto(app.url)
  await page.getByRole('link', { name: /Start/ }).click()
  await reveal(page)
  await page.keyboard.press('3')
  await reveal(page)
  await page.keyboard.press('4')
  await expect(page.getByRole('status')).toContainText('Easy chosen')

  // Staying is the answer to the browser's question, so the page and both grades are still there.
  await page.evaluate(() => location.reload())
  await expect.poll(() => asked).toEqual(['beforeunload'])
  await page.evaluate(() => history.back())
  await expect(grades(page)).toBeVisible()
  expect(logs(app.dir)).toHaveLength(0)

  release()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  expect(logs(app.dir).map((l) => l.rating)).toEqual([3, 4])
})

test('REQ-024 Today and Review show the same number after grades, undo and leaving', async ({ page, app }) => {
  const left = page.getByText(/^\d+ left/)
  await openReview(page, app.url)
  for (const keys of [['3', '3', '4'], ['1', '4'], ['z'], ['4', '4', '4', '3']] as const) {
    for (const key of keys) {
      if (key === 'z') {
        await page.keyboard.press('ControlOrMeta+z')
        await expect(page.getByRole('status')).toContainText('Grade undone')
      } else {
        await reveal(page)
        await gradeSaved(page, key)
      }
    }
    await page.getByRole('link', { name: 'Leave review' }).click()
    const today = await page.getByText(/^\d+ to review/).innerText()
    await page.getByRole('link', { name: /Continue/ }).click()
    await expect(left).toHaveText(new RegExp(`^${Number.parseInt(today)} left`))
  }
})

test('REQ-020 a damaged database is restored from a copy', async ({ page, app }) => {
  const db = (...args: string[]) =>
    execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/db/cli.ts', ...args], {
      env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: app.dir, VIRE_CONTENT_DIR: join(app.dir, 'no-content') },
      encoding: 'utf8',
    })
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  await app.stop('SIGTERM')
  const copy = db('backup').trim().split('/').at(-1) ?? ''
  await app.start()
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  await app.stop('SIGKILL')

  expect(db('restore', copy)).toMatch(/^1 reviews are newer[\s\S]*Nothing was changed/)
  expect(logs(app.dir)).toHaveLength(2)
  writeFileSync(join(app.dir, 'vire.db'), 'damaged')
  await app.start()
  await page.goto(app.url)
  await expect(page.getByRole('alert')).toBeVisible()
  await app.stop('SIGTERM')
  db('restore', copy, '--yes')
  expect(logs(app.dir)).toHaveLength(1)
  await app.start()
  await openReview(page, app.url)
  await expect(field(page)).toBeVisible()
})

test('REQ-020 a missing database does not replace the copies with an empty one', async ({ page, app }) => {
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  await app.stop('SIGTERM')
  // The next start copies the database with its review.
  await app.start()
  await page.goto(app.url)
  await expect(page.getByText(/to review/)).toBeVisible()
  await app.stop('SIGTERM')
  const kept = () =>
    Math.max(...readdirSync(join(app.dir, 'backups')).filter((n) => n.endsWith('.db')).map((n) => query<{ n: number }>(app.dir, 'SELECT count(*) AS n FROM review_logs', `backups/${n}`)[0]?.n ?? 0))
  expect(kept()).toBe(1)

  for (const end of ['', '-wal', '-shm']) rmSync(join(app.dir, `vire.db${end}`), { force: true })
  await app.start()
  await page.goto(app.url)
  await expect(page.getByRole('alert').or(page.getByText(/to review/))).toBeVisible()
  expect(kept()).toBe(1)
})
