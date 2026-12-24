/** The sentence builder (R7.3.1): by keyboard alone, by touch alone, and what it says about each kind of answer. */
import type { Page } from '@playwright/test'
import { clean } from './clean'
import { expect, gotoReady, test, type App } from './helpers'

const DECISION = 'Total or partitive: the four-step decision'
const EXISTENTIAL = 'There is: the existential sentence'
const PART = { chapters: ['fi.object.decision', 'fi.sentences.existential'] }

const builder = (page: Page) => page.getByRole('region', { name: 'Build the sentence' })
const pieces = (page: Page) => builder(page).getByRole('group', { name: 'Pieces' }).getByRole('button')
const line = (page: Page) => builder(page).getByRole('group', { name: 'Your sentence' })
const status = (page: Page) => builder(page).getByRole('status')
const answer = (page: Page) => builder(page).getByRole('group', { name: /The answer$/ })

async function open(page: Page, app: App, title: string) {
  await gotoReady(page, `${app.url}/finnish`)
  await expect(page.locator('h2 button[aria-expanded]').first()).toBeVisible()
  const expandAll = page.getByRole('button', { name: 'Expand all' })
  if (await expandAll.isVisible()) await expandAll.click()
  await page.getByRole('link', { name: title }).first().click()
  await expect(builder(page)).toBeVisible()
}
/** The key of the piece that shows this word. */
const key = async (page: Page, word: string) => (await pieces(page).filter({ hasText: word }).locator('kbd').innerText()).trim()

test('R7.3.1 a sentence is built, corrected and finished with the keyboard alone', async ({ page, part }) => {
  await open(page, await part(PART), DECISION)
  await expect(builder(page)).toContainText('1 of 6. No Finnish speaker has read this sentence yet.')
  await expect(builder(page)).toContainText('We aren’t selling the flat yet.')
  // REQ-006: the form is nowhere on the page before the answer, labels included.
  expect(await builder(page).innerHTML()).not.toContain('asuntoa')

  await pieces(page).first().focus()
  for (const word of ['emme', 'myy', 'asunto']) await page.keyboard.press(await key(page, word))
  // The field of a base word has the focus at once, and a number typed in it still places a piece.
  const field = builder(page).getByRole('textbox', { name: 'The form of asunto' })
  await expect(field).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(status(page)).toHaveText('One piece is not in the sentence yet.')
  await page.keyboard.type('asunnon')
  await page.keyboard.press(await key(page, 'vielä'))
  await expect(field).toHaveValue('asunnon')
  await page.keyboard.press('Enter')
  await expect(status(page)).toContainText('asunnon is not the form that fits here. The sentence is negative')
  await expect(status(page)).toContainText('The order is right.')
  await expect(field).toHaveAttribute('aria-invalid', 'true')

  // The last piece goes back with Backspace, and so does a base word whose field is empty.
  await line(page).focus()
  await page.keyboard.press('Backspace')
  await expect(pieces(page)).toHaveCount(1)
  await expect(status(page)).toBeEmpty()
  await field.fill('')
  await field.press('Backspace')
  await expect(pieces(page)).toHaveCount(2)
  await page.keyboard.press(await key(page, 'asunto'))
  await page.keyboard.type('asuntoa')
  await page.keyboard.press(await key(page, 'vielä'))
  await page.keyboard.press('Enter')
  await expect(answer(page)).toBeFocused()
  await expect(answer(page)).toContainText('That is right.')
  await expect(answer(page)).toContainText('Emme myy asuntoa vielä.')
  await expect(answer(page).getByRole('listitem').filter({ hasText: 'Emme vielä myy asuntoa.' })).toBeVisible()
  // The tree on the same page has not heard any of the numbers.
  await expect(page.getByRole('button', { name: 'Start again' })).toHaveCount(0)
  await answer(page).getByRole('button', { name: 'Next sentence' }).press('Enter')
  await expect(builder(page)).toContainText('2 of 6')
  // The next sentence is ready for the keys at once.
  await expect(line(page)).toBeFocused()
  await page.keyboard.press('1')
  await expect(line(page).getByRole('button')).toHaveCount(1)
})

test.describe('by touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('R7.3.1 a sentence is built by touch alone, and an order with another meaning says which', async ({ page, part }) => {
    await open(page, await part(PART), EXISTENTIAL)
    const tap = (word: string) => pieces(page).filter({ hasText: word }).tap()
    for (const word of ['puhelin', 'on', 'laukku']) await tap(word)
    await builder(page).getByRole('textbox').fill('laukussa')
    await builder(page).getByRole('button', { name: 'Check' }).tap()
    await expect(status(page)).toContainText('Every form is right.')
    await expect(status(page)).toContainText('it says something else. That says ‘the phone is in the bag’')
    await line(page).getByRole('button', { name: 'puhelin, take back' }).tap()
    await tap('puhelin')
    await line(page).getByRole('button', { name: 'on, take back' }).tap()
    await tap('on')
    // laukussa, puhelin, on: not on the list, and not called wrong.
    await builder(page).getByRole('button', { name: 'Check' }).tap()
    await expect(status(page)).toContainText('Vire does not know this order. Finnish order is free, so it can still be right.')
    await line(page).getByRole('button', { name: 'puhelin, take back' }).tap()
    await tap('puhelin')
    await builder(page).getByRole('button', { name: 'Check' }).tap()
    await expect(answer(page)).toContainText('Laukussa on puhelin.')
  })
})

test('R7.3.1 REQ-017 the right form is written as it is listed, each piece is said, and a long word stays on a phone', async ({ page, part }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, await part(PART), DECISION)
  await pieces(page).first().focus()
  for (const word of ['emme', 'myy']) await page.keyboard.press(await key(page, word))
  await expect(builder(page).locator('[aria-live=polite]')).toHaveText('emme myy')
  await page.keyboard.press(await key(page, 'asunto'))
  const field = builder(page).getByRole('textbox', { name: 'The form of asunto' })
  await field.fill('a'.repeat(90))
  await page.keyboard.press(await key(page, 'vielä'))
  await page.keyboard.press('Enter')
  await expect(status(page)).toContainText('is not the form that fits here')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await field.fill('ASUNTOA.')
  await page.keyboard.press('Enter')
  await expect(answer(page)).toContainText('Emme myy asuntoa vielä.')
  await expect(answer(page)).not.toContainText('ASUNTOA')
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`REQ-025 the sentence builder is clean in every state: ${colorScheme}`, async ({ page, part }) => {
    await page.emulateMedia({ colorScheme })
    await open(page, await part({ chapters: ['fi.object.decision'] }), DECISION)
    await clean(page, 'builder, empty')
    await pieces(page).first().focus()
    for (const word of ['myy', 'vielä', 'emme', 'asunto']) await page.keyboard.press(await key(page, word))
    await builder(page).getByRole('textbox').fill('asunnon')
    await page.keyboard.press('Enter')
    await expect(status(page)).toContainText('Vire does not know this order')
    await clean(page, 'builder, two remarks')
    await builder(page).getByRole('button', { name: 'Show answer' }).click()
    await expect(answer(page)).not.toContainText('That is right.')
    await expect(answer(page)).toContainText('Myy vielä emme asunnon.')
    await clean(page, 'builder, answer')
  })
}
