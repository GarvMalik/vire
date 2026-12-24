/** Journey (d), REQ-012: a chapter of one's own with an item of one's own, found by search, asked in study, and mixed in a contrast drill. */
import type { Page } from '@playwright/test'
import { answer, asked, clearTeach, DAY, expect, findAnywhere, gradeSaved, openReview, prompt, query, reveal, test, type App } from './helpers'

const FIRST = 'Oma luku yksi'
const SECOND = 'Oma luku kaksi'
const SET = 'Minun sekoitukseni'
const WORD = 'sarvikuono'

async function makeChapter(page: Page, app: App, name: string) {
  await page.goto(`${app.url}/finnish`)
  await page.getByRole('button', { name: 'Make a chapter' }).press('Enter')
  await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Name' })).toBeFocused()
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function addItems(page: Page, items: { search: string; lemma: string }[]) {
  await page.getByRole('button', { name: 'Add or take out items' }).press('Enter')
  const picker = page.getByRole('dialog')
  for (const { search, lemma } of items) {
    await expect(picker.getByRole('searchbox', { name: 'Search' })).toBeVisible()
    await picker.getByRole('searchbox', { name: 'Search' }).fill(search)
    await picker.getByRole('button', { name: `Add ${lemma}`, exact: true }).first().press('Enter')
    await expect(picker.getByRole('status').first()).toHaveText(`Added ${lemma}.`)
  }
  await page.keyboard.press('Escape')
  await expect(picker).toHaveCount(0)
}

const lemmasOf = (app: App, key: string, n: number) =>
  query<{ lemma: string }>(
    app.dir,
    `SELECT n.lemma FROM notes n JOIN collection_notes m ON m.note_id = n.id JOIN collections c ON c.id = m.collection_id
     WHERE c.content_key = '${key}' GROUP BY n.lemma HAVING count(*) = 1 ORDER BY m.position LIMIT ${n}`,
  ).map(({ lemma }) => ({ search: lemma, lemma }))

test('REQ-012 REQ-005 REQ-015 own chapters, an own item, search, study and a contrast drill from an own set', async ({ page, part }) => {
  test.setTimeout(60_000)
  const app = await part({ chapters: ['fi.object.aspect', 'fi.object.partitive-verbs'] })
  await makeChapter(page, app, FIRST)

  // The item, with no key: the panel says so and offers the form.
  await page.keyboard.press('n')
  const panel = page.getByRole('dialog', { name: 'Capture' })
  await expect(panel.getByRole('textbox', { name: 'Word, sentence, concept or link' })).toBeFocused()
  await page.keyboard.type(WORD)
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('combobox', { name: 'Recognised as' })).toHaveValue('fi-word')
  await expect(panel).toContainText(/key/)
  await panel.getByRole('textbox', { name: 'Meaning', exact: true }).fill('rhinoceros')
  await panel.getByRole('button', { name: /^Add \d cards?$/ }).press('Enter')
  await expect(panel.getByRole('status')).toContainText('Added 2 cards')
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)

  await addItems(page, [{ search: WORD, lemma: WORD }, ...lemmasOf(app, 'fi.object.aspect', 3)])
  await expect(page.getByRole('list', { name: 'What you practise' }).getByRole('listitem')).toHaveCount(4)
  await makeChapter(page, app, SECOND)
  await addItems(page, lemmasOf(app, 'fi.object.partitive-verbs', 3))
  await expect(page.getByRole('list', { name: 'What you practise' }).getByRole('listitem')).toHaveCount(3)

  // The set.
  await page.getByRole('button', { name: 'Contrast sets' }).press('Enter')
  await page.getByRole('button', { name: 'Make a set' }).press('Enter')
  await expect(page.getByRole('textbox', { name: 'Name of the set' })).toBeFocused()
  await page.keyboard.type(SET)
  await page.getByRole('combobox', { name: 'Another chapter or deck' }).selectOption({ label: FIRST })
  await page.getByRole('button', { name: 'Add to the set' }).press('Enter')
  await page.getByRole('button', { name: 'Save set' }).press('Enter')
  await expect(page.getByText('Set saved.')).toBeVisible()
  await expect(page.getByRole('dialog')).toContainText(SET)

  // Search.
  await page.goto(`${app.url}/words?tab=all`)
  await page.getByRole('searchbox', { name: 'Search' }).fill('sarvikuo')
  await page.getByRole('list', { name: 'Words' }).getByRole('link', { name: WORD }).press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: WORD })).toBeVisible()
  await expect(page.getByRole('list', { name: 'Chapters and decks with this item' })).toContainText(FIRST)

  // Study: at once, and without starting anything, because one's own chapters count as started (REQ-024).
  await page.goto(app.url)
  await expect(page.getByText('7 to review')).toBeVisible()
  await openReview(page, app.url)
  const texts: string[] = []
  while (await prompt(page).count()) {
    texts.push((await asked(page, app)).text)
    await reveal(page)
    await gradeSaved(page, '4')
    await clearTeach(page)
  }
  expect(texts).toHaveLength(7)
  expect(texts).toContain(WORD)

  // REQ-6201: first-sight Easy is capped <= 10d and settling requires >= 2 distinct successful study days.
  await app.later(11 * DAY)
  await openReview(page, app.url)
  while (await prompt(page).count()) {
    await reveal(page)
    await gradeSaved(page, '3')
  }

  await app.later(DAY)
  await page.goto(app.url)
  await page.getByRole('link', { name: `Start contrast drill: ${SET}` }).press('Enter')
  await expect(prompt(page)).toBeVisible()
  const order: string[] = []
  while (await prompt(page).count()) {
    expect(await findAnywhere(page, [FIRST, SECOND, SET])).toEqual([])
    await reveal(page)
    const named = await findAnywhere(page, [FIRST, SECOND])
    expect(named).toHaveLength(1)
    order.push(...named)
    await expect(answer(page)).toBeVisible()
    await gradeSaved(page, '3')
    expect(order.length).toBeLessThanOrEqual(7)
  }
  await expect(page.getByText('The drill is done.')).toBeVisible()
  // Four and three can be mixed with no two in a row.
  expect(order).toEqual([FIRST, SECOND, FIRST, SECOND, FIRST, SECOND, FIRST])
})
