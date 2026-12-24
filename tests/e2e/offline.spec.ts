/** Journey (f), REQ-015: no key, and neither the browser nor the server can reach anything outside this computer. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { answer, answerWith, asked, clearTeach, createApp, drawer, expect, field, finished, gotoReady, gradeSaved, logs, partOfCourse, prompt, query, reveal, skip, test } from './helpers'

test('REQ-015 REQ-019 a day without network and keys: chapters, study, checking, search, editing, capture, sound and export, with no error', async ({ page }) => {
  test.setTimeout(90_000)
  const content = partOfCourse({ chapters: ['fi.object.partitive-verbs'] })
  const tried = join(content, 'tried.txt')
  const app = await createApp(content, undefined, { env: { VIRE_E2E_TRIED: tried }, imports: ['./tests/e2e/no-network.ts'] })
  const outside: string[] = []
  const problems: string[] = []
  page.on('request', (r) => !r.url().startsWith(app.url) && outside.push(r.url()))
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  await page.route((url) => url.origin !== app.url, (route) => route.abort())
  try {
    // Supplied content, read and started.
    await gotoReady(page, `${app.url}/finnish`)
    await page.getByRole('listitem').getByRole('link', { name: 'Verbs that take the partitive' }).press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Verbs that take the partitive' })).toBeVisible()
    await page.getByRole('button', { name: 'Start this chapter' }).press('Enter')
    await expect(page.getByText('Its new cards come up in Today.')).toBeVisible()

    // Sound: this computer's voice makes the recording, and it is kept.
    const recording = page.waitForResponse((r) => r.url().includes('/audio/'), { timeout: 30_000 })
    await page.getByRole('button', { name: /^Play the standard sentence/ }).first().press('Enter')
    expect((await recording).ok()).toBe(true)

    // Study with a wrong answer, a right one and an edit.
    await page.goto(`${app.url}/review`)
    await clearTeach(page)
    let wrong = 0
    let right = 0
    while (await prompt(page).count()) {
      const card = await asked(page, app)
      if (await field(page).count()) {
        await answerWith(page, wrong === 0 ? 'väärin' : card.display)
        if (wrong === 0) {
          await expect(drawer(page)).toBeVisible()
          await skip(page)
          wrong++
          await clearTeach(page)
          continue
        }
        await expect(answer(page)).toContainText(/Matches/)
        right++
        if (right === 1) {
          await page.keyboard.press('e')
          await page.getByRole('dialog', { name: 'Edit card' }).getByRole('button', { name: /^Save/ }).press('Enter')
          await expect(page.getByRole('dialog')).toHaveCount(0)
        }
      } else await reveal(page)
      await gradeSaved(page, '4')
      await clearTeach(page)
    }
    await expect(finished(page)).toBeVisible()
    expect(right).toBeGreaterThan(1)
    expect(logs(app.dir).length).toBeGreaterThan(5)

    // Search by a form that is not in the text.
    await page.goto(`${app.url}/words?tab=all`)
    const lemma = query<{ lemma: string }>(app.dir, "SELECT lemma FROM notes WHERE track = 'fi' ORDER BY id LIMIT 1")[0]?.lemma ?? ''
    await page.getByRole('searchbox', { name: 'Search' }).fill(lemma)
    await expect(page.getByRole('list', { name: 'Words' }).getByRole('link').first()).toBeVisible()

    // Capture says once that there is no key. A link needs the network, and says so.
    await gotoReady(page, app.url)
    await page.keyboard.press('ControlOrMeta+k')
    const panel = page.getByRole('dialog', { name: 'Capture' })
    const box = panel.getByRole('textbox', { name: 'Word, sentence, concept or link' })
    await expect(box).toBeFocused()
    await page.keyboard.type('sarvikuono')
    await page.keyboard.press('Enter')
    await expect(panel.getByText('No AI key is set up, so fill in the form yourself.')).toBeVisible()
    await panel.getByRole('textbox', { name: 'Meaning', exact: true }).fill('rhinoceros')
    await panel.getByRole('button', { name: /^Add 2 cards$/ }).press('Enter')
    await expect(panel.getByRole('status')).toContainText('Added 2 cards')
    await page.keyboard.press('Escape')

    // Memory, settings and an export.
    for (const path of ['/memory', '/settings', '/decks', '/words/doubtful', '/leeches']) {
      await page.goto(app.url + path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0)
    }
    expect((await page.request.get(`${app.url}/export/json`)).ok()).toBe(true)

    expect(outside).toEqual([])
    expect(problems).toEqual([])
    expect(existsSync(tried) ? readFileSync(tried, 'utf8') : '').toBe('')
  } finally {
    await app.remove()
  }
})
