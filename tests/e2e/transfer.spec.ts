/** Journey (e), REQ-014 and REQ-020: export, import into another installation, CSV and Anki files, and a backup restored. */
import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { answer, asked, clearTeach, createApp, DAY, expect, field, gotoReady, gradeSaved, logs, openReview, prompt, query, reveal, schedule, skip, test, type App } from './helpers'

const importing = (page: Page) => page.getByRole('region', { name: 'Import' })
const backups = (page: Page) => page.getByRole('region', { name: 'Backups' })

async function chooseFile(page: Page, app: App, name: string, text: string | Buffer) {
  await page.goto(`${app.url}/settings?tab=data`)
  await page.getByLabel('File to import').setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
  await expect(importing(page).getByRole('heading', { name: `What ${name} would do` })).toBeFocused()
}

async function runImport(page: Page) {
  await importing(page).getByRole('button', { name: 'Import what is new' }).press('Enter')
  await expect(importing(page).getByText(/^Imported: /)).toBeFocused()
}

async function download(page: Page, name: RegExp) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name }).press('Enter')])
  return { name: file.suggestedFilename(), text: readFileSync(await file.path(), 'utf8') }
}

/** Everything that was made or done, apart from sessions' own bookkeeping. */
const history = (app: App) => ({
  schedule: schedule(app.dir),
  logs: query(app.dir, 'SELECT * FROM review_logs ORDER BY id'),
  remediations: query(app.dir, 'SELECT * FROM remediations ORDER BY id'),
  notes: query(app.dir, 'SELECT id, lemma, data, doubt_note FROM notes ORDER BY id'),
})

test('REQ-014 an export imported into another installation gives the same schedule and history, and a second time nothing', async ({ page, app }) => {
  test.setTimeout(60_000)
  await openReview(page, app.url)
  await page.keyboard.type('pöytällä')
  await page.keyboard.press('Enter')
  await skip(page)
  for (const key of ['3', '4', '2', '3'] as const) {
    await reveal(page)
    await gradeSaved(page, key)
  }
  await page.keyboard.press('ControlOrMeta+z')
  await expect(page.getByText('Grade undone.')).toBeVisible()
  await app.later(DAY)
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  const before = history(app)
  expect(before.logs).toHaveLength(6)

  await page.goto(`${app.url}/settings?tab=data`)
  const { name, text } = await download(page, /Everything/)
  expect(name).toMatch(/^vire-\d{4}-\d\d-\d\d\.json$/)

  const other = await createApp()
  try {
    await other.later(DAY)
    await openReview(page, other.url)
    expect(logs(other.dir)).toHaveLength(0)
    await chooseFile(page, other, name, text)
    await expect(importing(page)).toContainText('6 reviews')
    expect(logs(other.dir), 'the preview saves nothing').toHaveLength(0)
    await runImport(page)
    expect(history(other)).toEqual(before)

    // Study goes on where it was.
    await openReview(page, app.url)
    const here = (await asked(page, app)).id
    const left = await page.getByText(/^\d+ left/).innerText()
    await openReview(page, other.url)
    expect((await asked(page, other)).id).toBe(here)
    await expect(page.getByText(/^\d+ left/)).toHaveText(left)

    await chooseFile(page, other, name, text)
    await expect(importing(page)).toContainText('There is nothing to add from this file.')
    await expect(importing(page).getByRole('button', { name: 'Import what is new' })).toHaveCount(0)
    expect(history(other)).toEqual(before)
  } finally {
    await other.remove()
  }
})

test('REQ-014 a file that is not whole or not ours is refused and changes nothing', async ({ page, app }) => {
  await openReview(page, app.url)
  await page.goto(`${app.url}/settings?tab=data`)
  const { text } = await download(page, /Everything/)
  const before = history(app)
  for (const bad of [text.slice(0, text.length / 2), '{"format":"vire"}', '[1,2']) {
    await page.goto(`${app.url}/settings?tab=data`)
    await page.getByLabel('File to import').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(bad) })
    await expect(importing(page).getByRole('alert')).not.toBeEmpty()
    await expect(importing(page).getByRole('button', { name: 'Import what is new' })).toHaveCount(0)
  }
  expect(history(app)).toEqual(before)
})

const ANKI = ['#separator:tab', '#html:true', '#columns:Front\tBack', 'majava\t<b>beaver</b>', 'näätä\tpine marten<br>(a mustelid)', 'yksinäinen'].join('\n')

test('REQ-014 the template, filled in, becomes cards with their level, note and both registers', async ({ page, app }) => {
  await page.goto(`${app.url}/settings?tab=data`)
  expect((await download(page, /Instructions for an AI/)).name).toBe('vire-instructions-for-ai.md')
  const template = await download(page, /Template to fill in/)
  expect(template.name).toBe('vire-words.csv')
  await chooseFile(page, app, 'mine.csv', `${template.text}viitsiä,to be bothered to,B1,Mostly in *negatives*.,En viitsinyt lähteä ulos.,Mä en viittiny lähtee ulos.,I couldn’t be bothered to go out.\r\n`)
  await expect(importing(page)).toContainText('Adds 1 item')
  await expect(importing(page)).toContainText('Also reads these columns: level, note, example, spoken example, example meaning.')
  await runImport(page)

  await page.goto(`${app.url}/words?tab=all`)
  await page.getByLabel('Level').selectOption('B1')
  await page.getByRole('searchbox', { name: 'Search' }).fill('viitsiä')
  await page.getByRole('list', { name: 'Words' }).getByRole('link', { name: /viitsiä/ }).first().click()
  await expect(page.locator('#content')).toContainText('Mä en viittiny lähtee ulos.')
  await expect(page.locator('#content')).toContainText('Mostly in negatives.')
})

test('REQ-014 QA5-30 the template with its columns swapped still leaves out the examples and keeps level and note', async ({ page, app }) => {
  const template = await (await fetch(`${app.url}/import-help/template`)).text()
  await chooseFile(page, app, 'mine.csv', `${template}kissa,cat,A1,Also a pet name.,Kissa nukkuu.,,The cat is asleep.\r\n`)
  await expect(importing(page)).toContainText('Adds 1 item')
  await importing(page).getByLabel('Column for the front').selectOption({ label: 'meaning' })
  await importing(page).getByLabel('Column for the back').selectOption({ label: 'word' })
  const first = importing(page).getByRole('table', { name: 'The first rows of the file' })
  await expect(first).toContainText(/cat\s*kissa/)
  await expect(first).not.toContainText('#')
  await expect(importing(page)).toContainText('Adds 1 item')
  await expect(importing(page)).toContainText('Also reads these columns: level, note, example')
})

test('REQ-014 CSV and Anki text become decks that can be studied, and bad rows are named', async ({ page, app }) => {
  const csv = 'front;back\r\n"hirvi; iso";"elk ""moose"""\r\n=1+1;formula\r\norava;squirrel\r\n'
  await chooseFile(page, app, 'elaimet.csv', csv)
  await expect(importing(page).getByRole('table', { name: 'The first rows of the file' })).toContainText('hirvi; iso')
  await expect(importing(page).getByRole('table')).toContainText('elk "moose"')
  await expect(importing(page).getByRole('textbox', { name: 'Name of the new deck' })).toHaveValue('elaimet')
  await expect(importing(page)).toContainText('Adds 3 items')
  await runImport(page)

  await chooseFile(page, app, 'pohjola.txt', ANKI)
  await expect(importing(page)).toContainText('Adds 2 items')
  await expect(importing(page)).toContainText(/Line 6: /)
  await expect(importing(page).getByRole('table', { name: 'The first rows of the file' })).toContainText('beaver')
  await expect(importing(page)).not.toContainText('<b>')
  await runImport(page)

  await page.goto(`${app.url}/words`)
  for (const deck of ['elaimet', 'pohjola']) await expect(page.getByRole('button', { name: new RegExp(`^Show words.*${deck}$`) })).toBeVisible()
  await page.getByRole('tab', { name: 'All words' }).click()
  await page.getByRole('searchbox', { name: 'Search' }).fill('majava')
  await expect(page.getByRole('list', { name: 'Words' }).getByRole('listitem')).toHaveCount(1)

  // A deck of one's own counts as started, so its cards come up after the twelve that are there.
  await page.goto(`${app.url}/settings`)
  await page.getByRole('textbox', { name: 'Finnish', exact: true }).fill('60')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Saved.', { exact: true })).toBeVisible()
  await openReview(page, app.url)
  const texts: string[] = []
  while (await prompt(page).count()) {
    const card = await asked(page, app)
    texts.push(card.text)
    if (card.text === 'majava') {
      await reveal(page)
      await expect(answer(page)).toContainText('beaver')
    } else await reveal(page)
    await gradeSaved(page, '4')
    await clearTeach(page)
    expect(texts.length).toBeLessThan(40)
  }
  expect(texts).toEqual(expect.arrayContaining(['majava', 'orava', 'hirvi; iso', 'näätä']))

  // Out again: a formula is escaped for a spreadsheet, and Anki's file holds the cards.
  await page.goto(`${app.url}/settings?tab=data`)
  const out = await download(page, /Cards \(CSV\)/)
  expect(out.text).toContain("'=1+1")
  expect(out.text).not.toMatch(/(^|,|")=1\+1/m)
  const anki = await download(page, /Cards for Anki/)
  expect(anki.text).toMatch(/^#separator:tab/i)
  expect(anki.text).toContain('majava')
  expect((await download(page, /Markdown/)).text).toContain('majava')
})

test('REQ-020 a backup made and restored from settings: it names the newer reviews, and brings back the state it was made in', async ({ page, app }) => {
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  await page.goto(`${app.url}/settings?tab=data`)
  await page.getByRole('button', { name: /Older file backups/ }).click()
  await backups(page).getByRole('button', { name: 'Make a backup now' }).press('Enter')
  await expect(backups(page).getByText('Backup made.')).toBeVisible()
  const kept = history(app)
  await openReview(page, app.url)
  for (const key of ['3', '4'] as const) {
    await reveal(page)
    await gradeSaved(page, key)
  }

  await page.goto(`${app.url}/settings?tab=data`)
  await page.getByRole('button', { name: /Older file backups/ }).click()
  const copy = backups(page).getByRole('button', { name: /^Restore the copy.*Made by you$/ })
  await copy.press('Enter')
  const question = page.getByRole('dialog', { name: 'Restore a backup' })
  await expect(question).toContainText('2 reviews are newer than this copy and will no longer be in use.')
  await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(question).toHaveCount(0)
  expect(logs(app.dir)).toHaveLength(3)

  await copy.press('Enter')
  const reloaded = page.waitForEvent('load')
  await question.getByRole('button', { name: 'Restore and set aside 2 reviews' }).press('Enter')
  await reloaded
  await page.getByRole('button', { name: /Older file backups/ }).click()
  await expect(backups(page)).toContainText('Made before a restore, 3 reviews')
  expect(history(app)).toEqual(kept)
  // And study goes on from there.
  await openReview(page, app.url)
  await reveal(page)
  await gradeSaved(page, '3')
  expect(logs(app.dir)).toHaveLength(2)
  await expect(field(page).or(prompt(page)).first()).toBeVisible()
})

test('REQ-014 REQ-6106 B8 a large file that takes a while to read is waited for', async ({ page, app }) => {
  await page.clock.install()
  await gotoReady(page, `${app.url}/settings?tab=data`)
  let send = () => {}
  const held = new Promise<void>((done) => (send = done))
  let asked = 0
  await page.route(/_serverFn/, async (route) => {
    if (!(route.request().postData() ?? '').includes('zzsana')) return route.continue()
    asked++
    await held
    await route.continue()
  })
  await page.getByLabel('File to import').setInputFiles({ name: 'big.csv', mimeType: 'text/plain', buffer: Buffer.from('front,back\nzzsana,word\n') })
  await expect.poll(() => asked).toBe(1)
  await page.clock.fastForward(60_000)
  await expect(importing(page).getByText(/took too long/)).toHaveCount(0)
  send()
  await expect(importing(page).getByRole('heading', { name: 'What big.csv would do' })).toBeFocused()
})
