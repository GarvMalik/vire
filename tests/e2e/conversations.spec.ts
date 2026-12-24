/** REQ-034: a conversation with one turn left for the learner. */
import { clean } from './clean'
import { answer, expect, field, findAnywhere, gotoReady, logs, openReview, PICKED, prompt, start, test, undoButton, type Part } from './helpers'

const CAFE: Part = { items: [{ find: (n) => n.key === 'fi.everyday-dialogues.kahvilassa', cards: (c) => c.prompt.text.startsWith('Order') }] }
const OPEN = ['Kahvi ja korvapuusti, kiitos.', 'Saisinks mä kahvin ja korvapuustin?', 'Tuleeks muuta?', 'Voinks mä maksaa kortilla?']

test('REQ-034 the turns so far can be read, heard and switched, and nothing of the open turn shows before it is written', async ({ page, part }) => {
  const app = await part(CAFE)
  start(app, PICKED)
  const said: string[] = []
  await page.route(/\/_serverFn\//, (route) => {
    const body = route.request().postData() ?? ''
    if (!body.includes('"rate"')) return route.continue()
    said.push(body)
    return route.abort()
  })
  await openReview(page, app.url)
  const before = page.getByRole('list', { name: 'The conversation so far' })
  await expect(before.getByRole('listitem')).toHaveCount(1)
  await expect(prompt(page)).toContainText('Order a coffee and a cinnamon roll.')
  expect(await findAnywhere(page, OPEN)).toEqual([])
  expect(said).toEqual([])
  await clean(page, 'a conversation before the answer')

  await field(page).blur()
  await page.keyboard.press('a')
  await expect.poll(() => said.length).toBe(1)
  expect(said[0]).toContain('Mitä saisi olla?')

  await field(page).fill('Yks kahvi, kiitos.')
  await page.keyboard.press('Enter')
  await expect(answer(page)).toContainText('Yks kahvi, kiitos.')
  await expect(answer(page)).toContainText('Saisinks mä kahvin ja korvapuustin?')
  await expect(page.getByRole('list', { name: 'How the conversation goes on' }).getByRole('listitem')).toHaveCount(2)
  // Nothing is marked: the learner grades.
  await expect(page.getByText(/Matches|Expected|suggested/)).toHaveCount(0)
  await clean(page, 'a conversation with its answers')

  await page.keyboard.press('r')
  await expect(answer(page)).toContainText('Saisinko kahvin ja korvapuustin?')
  await expect(answer(page)).not.toContainText('Saisinks')
  // What is heard stays spoken Finnish.
  await page.getByRole('button', { name: 'Play answer 2', exact: true }).click()
  await expect.poll(() => said.length).toBe(2)
  expect(said[1]).toContain('Saisinks mä kahvin')

  await page.setViewportSize({ width: 320, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await clean(page, 'a conversation on a small phone')
  await expect(async () => {
    await page.keyboard.press('3')
    await expect(undoButton(page)).toBeVisible({ timeout: 200 })
  }).toPass()
  expect(logs(app.dir).map((l) => l.rating)).toEqual([3])
})

test('REQ-034 the page of a conversation shows all of it, and finds it by a word that is said in it', async ({ page, part }) => {
  const app = await part(CAFE)
  await gotoReady(page, `${app.url}/words?tab=all`)
  await page.getByRole('searchbox').fill('korvapuusti')
  await expect(page.getByRole('link', { name: /koira|kissa/ })).toHaveCount(0)
  await page.getByRole('link', { name: /kahvilassa/ }).first().click()
  const talk = page.getByRole('list', { name: 'The conversation', exact: true })
  await expect(talk.getByRole('listitem')).toHaveCount(4)
  await expect(talk).toContainText('Tuleeks muuta?')
  await page.getByRole('button', { name: 'Show standard Finnish' }).click()
  await expect(talk).toContainText('Tuleeko muuta?')
  await clean(page, 'the page of a conversation')
})
