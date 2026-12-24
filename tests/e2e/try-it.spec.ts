/** One question after a section (R7.3.3): what it says, that it gives nothing away, and that it keeps nothing. */
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { clean } from './clean'
import { createApp, expect, gotoReady, partOfCourse, query, test, type App } from './helpers'

const CHAPTERS = { 'fi.verbs.past': 'The past tense', 'fi.nouns.basic-forms': 'The basic form', 'fi.nouns.plural-stem': 'The plural stem', 'fi.nouns.gradation': 'gradation', 'fi.sentences.substitutes-reported': 'Clause substitutes: manner and reported speech' }
type Body = { key: string; title: string; body: { sections: { heading: string; exercises?: { kind: string; answer: { display: string; accept: string[] } }[] }[] } }
const root = join(import.meta.dirname, '../../src/content/chapters')
const files: Body[] = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(root, f), 'utf8')) as Body)

const asked = (page: Page) => page.getByRole('group', { name: 'Try it' })
async function open(page: Page, app: App, title: string) {
  await gotoReady(page, `${app.url}/finnish`)
  await expect(page.locator('h2 button[aria-expanded]').first()).toBeVisible()
  const expandAll = page.getByRole('button', { name: 'Expand all' })
  if (await expandAll.isVisible()) await expandAll.click()
  await page.getByRole('link', { name: title }).first().click()
  await expect(asked(page).first()).toBeVisible()
}
/** Every table of the database, as text. */
const everything = (dir: string) =>
  Object.fromEntries(
    query<{ name: string }>(dir, `SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%_fts%'`).map(({ name }) => [name, JSON.stringify(query(dir, `SELECT * FROM "${name}"`))]),
  )

test('R7.3.3 each of the 15 sections asks one question right after it, and gives no answer away', async ({ page, course }) => {
  const chapters = files.filter((f) => f.key in CHAPTERS)
  expect(chapters).toHaveLength(5)
  for (const { title, body } of chapters) {
    await open(page, course, title)
    await expect(asked(page)).toHaveCount(3)
    for (const { heading, exercises } of body.sections) {
      const tries = exercises?.filter((e) => e.kind === 'try') ?? []
      expect(tries, heading).toHaveLength(1)
      const group = page.getByRole('region', { name: heading, exact: true }).getByRole('group', { name: 'Try it' })
      await expect(group).toBeVisible()
      // REQ-006: not in a label and not in an attribute either.
      const html = await group.innerHTML()
      for (const form of tries[0]?.answer.accept ?? []) expect(html).not.toMatch(new RegExp(`(^|[^\\p{L}])${form}([^\\p{L}]|$)`, 'iu'))
    }
  }
})

test('R7.3.3 an answer is judged at once with its reason, keeps nothing, and is gone after leaving', async ({ page, part }) => {
  const app = await part({ chapters: ['fi.verbs.past', 'fi.object.decision'] })
  await open(page, app, 'The past tense')
  const before = everything(app.dir)
  expect(Object.keys(before)).toEqual(expect.arrayContaining(['cards', 'review_logs', 'sessions', 'study_epochs', 'remediations']))
  const first = asked(page).first()
  const input = first.getByRole('textbox')
  await input.fill('laulivat')
  await input.press('Enter')
  await expect(first.getByRole('status')).toContainText('laulivat is not the form that fits here.')
  await expect(input).toBeFocused()
  await input.fill('lauloivat')
  await expect(first.getByRole('status')).toBeEmpty()
  await input.press('Enter')
  const answer = first.getByRole('group', { name: /The answer$/ })
  await expect(answer).toBeFocused()
  await expect(answer).toContainText('That is right.')
  await expect(answer).toContainText('lauloivat')

  const second = asked(page).nth(1)
  await second.getByRole('textbox').fill('xyz')
  await second.getByRole('button', { name: 'Show answer' }).click()
  await expect(second.getByRole('group', { name: 'The answer' })).toContainText('You wrote')
  await expect(second).not.toContainText('That is right.')

  await page.getByRole('link', { name: 'Back' }).click()
  await page.getByRole('link', { name: 'The past tense' }).first().click()
  await expect(asked(page).first().getByRole('textbox')).toHaveValue('')
  expect(everything(app.dir)).toEqual(before)
})

test('REQ-015 the exercises of a chapter work when neither the browser nor the server can reach anything', async ({ page }) => {
  const content = partOfCourse({ chapters: ['fi.verbs.past'] })
  const tried = join(content, 'tried.txt')
  const app = await createApp(content, undefined, { env: { VIRE_E2E_TRIED: tried }, imports: ['./tests/e2e/no-network.ts'] })
  try {
    const outside: string[] = []
    page.on('request', (r) => !r.url().startsWith(app.url) && outside.push(r.url()))
    await page.route((url) => url.origin !== app.url, (route) => route.abort())
    await open(page, app, 'The past tense')
    const input = asked(page).first().getByRole('textbox')
    await input.fill('lauloivat')
    await input.press('Enter')
    await expect(asked(page).first()).toContainText('That is right.')
    expect(outside).toEqual([])
    expect(existsSync(tried)).toBe(false)
  } finally {
    await app.remove()
    rmSync(content, { recursive: true, force: true })
  }
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`REQ-025 a question after a section is clean before and after its answer: ${colorScheme}`, async ({ page, part }) => {
    await page.emulateMedia({ colorScheme })
    await open(page, await part({ chapters: ['fi.verbs.past'] }), 'The past tense')
    await asked(page).first().getByRole('textbox').fill('laulivat')
    await asked(page).first().getByRole('button', { name: 'Check' }).click()
    await expect(asked(page).first().getByRole('status')).toContainText('laulivat')
    await asked(page).nth(1).getByRole('button', { name: 'Show answer' }).click()
    await clean(page, 'try it, one wrong and one shown')
  })
}
