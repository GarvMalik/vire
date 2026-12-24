/** REQ-006: the six modes. In each the answer is nowhere before reveal, and the keyboard alone is enough. */
import type { Page } from '@playwright/test'
import { answer, asked, choices, countAnywhere, drawer, expect, field, finished, findAnywhere, grades, logs, openReview, PICKED, prompt, query, start, test, undoButton, type App, type Asked, type Card, type Part } from './helpers'

const mode = (m: Card['mode'], more: (card: Card) => boolean = () => true) => {
  const cards = (card: Card) => card.mode === m && more(card)
  return { find: (note: { cards: Card[] }) => note.cards.some(cards), cards }
}

const one = (m: Card['mode'], more?: (card: Card) => boolean): Part => ({ items: [mode(m, more)] })

/** Everything on the card's other side that the question does not say itself. */
function otherSide(app: App, card: Asked): string[] {
  const row = query<{ prompt: string; answer: string }>(app.dir, `SELECT prompt, answer FROM cards WHERE id = '${card.id}'`)[0]
  const a = JSON.parse(row?.answer ?? '') as Card['answer']
  const plain = (text: string) => text.replaceAll('*', '')
  const all = [a.display, ...a.accept, a.form, a.note?.text, ...a.examples.flatMap((e) => [e.standard, e.spoken, e.gloss])]
  const question = plain(row?.prompt ?? '').toLowerCase()
  return [...new Set(all.filter((t) => t !== null && t !== undefined).map(plain))].filter((t) => !question.includes(t.toLowerCase()))
}

/** Listens to what the page asks to have spoken. */
function spoken(page: Page): string[] {
  const said: string[] = []
  page.on('request', (r) => {
    const body = r.postData() ?? ''
    if (body.includes('"rate"')) said.push(body)
  })
  return said
}

async function keepsItsAnswer(page: Page, app: App, card: Asked) {
  const secret = otherSide(app, card)
  expect(await findAnywhere(page, secret)).toEqual([])
  // The keys that could give it away do nothing of the kind.
  if (await field(page).count()) await field(page).blur()
  for (const key of ['r', 'e']) await page.keyboard.press(key)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await findAnywhere(page, secret)).toEqual([])
  await expect(grades(page)).toHaveCount(0)
}

const modes: [Card['mode'], Part][] = [
  ['flip', one('flip')],
  ['typed', one('typed')],
  ['register', one('register')],
  ['listen', one('listen')],
  ['decide', one('decide')],
  ['upgrade', one('upgrade', (c) => c.prompt.lang === 'en' && !c.prompt.turns)],
]

for (const [name, part_] of modes) {
  test(`REQ-006 REQ-017 ${name}: hidden until reveal, and done from the keyboard`, async ({ page, part }) => {
    const app = await part(part_)
    start(app, PICKED)
    const said = spoken(page)
    await page.goto(app.url)
    await expect(page.getByText('1 to review')).toBeVisible()
    await page.keyboard.press('Space')
    await expect(prompt(page)).toBeVisible()
    const card = await asked(page, app)
    expect(card.mode).toBe(name)
    await expect(field(page).or(prompt(page)).and(page.locator(':focus'))).toBeVisible()
    await keepsItsAnswer(page, app, card)

    if (card.options) {
      const shown = await choices(page).getByRole('button').allInnerTexts()
      expect(shown.map((t) => t.replace(/^\d\s*/, '')).sort()).toEqual([...card.options].sort())
      // Nothing about the right one is different, apart from its number and its words.
      const looks = await choices(page).getByRole('button').evaluateAll((all) =>
        all.map((e) => [...e.attributes].filter((a) => a.name !== 'aria-keyshortcuts').map((a) => `${a.name}=${a.value}`).join(' ')),
      )
      expect(new Set(looks).size).toBe(1)
      // Nor is it anywhere else on the page: each choice is there as often as the others.
      expect(new Set(await countAnywhere(page, card.options)).size).toBe(1)
      const at = String(shown.findIndex((t) => t.endsWith(card.display)) + 1)
      // Pressed twice: the second press must not grade.
      await page.keyboard.press(at)
      await page.keyboard.press(at)
      await expect(grades(page)).toBeVisible()
      await page.keyboard.press(at)
      expect(logs(app.dir)).toEqual([])
      await expect(prompt(page)).toBeVisible()
    } else if (name === 'flip') {
      await page.keyboard.press('Space')
    } else {
      // Space puts focus back in the field, and is not typed.
      await page.keyboard.press('Space')
      await expect(field(page)).toBeFocused()
      await page.keyboard.type(name === 'upgrade' ? 'My own version of it.' : card.display)
      await page.keyboard.press('Enter')
    }
    await expect(answer(page)).toBeFocused()
    await expect(answer(page)).toContainText(card.display)
    if (name === 'upgrade') {
      // No verdict: the learner's version above every model answer.
      const text = await answer(page).innerText()
      expect(text.indexOf('My own version of it.')).toBeLessThan(text.indexOf(card.display))
      for (const model of card.accept) expect(text).toContain(model)
      await expect(page.getByText(/Matches|Expected|suggested/)).toHaveCount(0)
    } else if (name !== 'flip') await expect(answer(page)).toContainText(/Matches/)
    if (name === 'register') await expect(page.locator('main')).toContainText(card.text)
    await expect(drawer(page)).toHaveCount(0)
    // A listening card is heard once by itself. No other card says anything unasked.
    if (name === 'listen') expect(said.map((body) => body.includes(card.display))).toEqual([true])
    else expect(said).toEqual([])

    await expect(async () => {
      await page.keyboard.press('3')
      await expect(undoButton(page)).toBeVisible({ timeout: 200 })
    }).toPass()
    expect(logs(app.dir).map((l) => l.rating)).toEqual([3])
  })
}

test('REQ-006 REQ-011 A before reveal never says the answer, and says the question where that is safe', async ({ page, part }) => {
  const app = await part({ items: [mode('typed'), mode('flip', (c) => c.prompt.lang === 'fi'), mode('flip', (c) => c.prompt.lang === 'en'), mode('register'), mode('decide', (c) => c.prompt.text.includes('___'))] })
  start(app, PICKED)
  const said = spoken(page)
  // What is asked for is enough: making eight recordings takes this computer's voice too long.
  await page.route(/\/_serverFn\//, (route) => ((route.request().postData() ?? '').includes('"rate"') ? route.abort() : route.continue()))
  await openReview(page, app.url)
  for (let i = 0; i < 5; i++) {
    const card = await asked(page, app)
    const before = said.length
    if (await field(page).count()) await field(page).blur()
    await page.keyboard.press('a')
    await page.keyboard.press('Shift+A')
    if (!card.text.includes('___')) await expect.poll(() => said.length).toBe(before + 2)
    for (const body of said.slice(before)) {
      expect(body).toContain(card.text.replaceAll('*', ''))
      if (!card.text.includes(card.display)) expect(body).not.toContain(card.display)
    }
    if (card.text.includes('___')) expect(said).toHaveLength(before)
    if (await field(page).count()) await page.getByRole('button', { name: 'Show answer' }).press('Enter')
    else await page.keyboard.press('Space')
    await expect(grades(page)).toBeVisible()
    await page.keyboard.press('4')
    await expect(undoButton(page)).toBeVisible()
    if (i < 4) await expect.poll(async () => (await asked(page, app)).id).not.toBe(card.id)
  }
  await expect(finished(page)).toBeVisible()
})

test('REQ-006 REQ-015 a listening card that nothing can play gives its place to another', async ({ page, part }) => {
  const app = await part({ items: [mode('listen'), mode('flip')] })
  start(app, PICKED)
  // No recording, and a browser with no voices.
  await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => [], cancel: () => {}, addEventListener: (_: string, f: () => void) => f(), speak: () => {} } }))
  await page.route('**/audio/**', (route) => route.abort())
  await openReview(page, app.url)
  await expect(page.getByRole('status')).toContainText('It waits for another day', { timeout: 20_000 })
  expect((await asked(page, app)).mode).toBe('flip')
  expect(logs(app.dir)).toEqual([])
  await page.keyboard.press('Space')
  await expect(grades(page)).toBeVisible()
  await page.keyboard.press('4')
  await expect(finished(page)).toBeVisible()
})

test('R7.4.2 REQ-006 sentence listening plays prompt.audio without leaking it before reveal, and replays it after', async ({ page, part }) => {
  const app = await part({ items: [mode('listen', (c) => Boolean(c.prompt.audio))] })
  start(app, PICKED)
  const said = spoken(page)
  await openReview(page, app.url)
  const card = await asked(page, app)
  const row = query<{ prompt: string }>(app.dir, `SELECT prompt FROM cards WHERE id = '${card.id}'`)[0]
  const clip = (JSON.parse(row?.prompt ?? '{}') as Card['prompt']).audio ?? ''
  expect(clip.length).toBeGreaterThan(5)
  // Before reveal: the spoken clip is nowhere in the DOM or accessibility tree, and is what is played.
  expect(await findAnywhere(page, [clip])).toEqual([])
  await expect.poll(() => said.length).toBeGreaterThanOrEqual(1)
  expect(said[0]).toContain(clip)

  // Reveal by choosing the right option, then verify "You heard" shows the clip and A replays it.
  const shown = await choices(page).getByRole('button').allInnerTexts()
  const at = String(shown.findIndex((t) => t.endsWith(card.display)) + 1)
  await expect(async () => {
    await page.keyboard.press(at)
    await expect(answer(page)).toBeFocused({ timeout: 200 })
  }).toPass()
  await expect(page.locator('main')).toContainText('You heard')
  await expect(page.locator('main')).toContainText(clip)

  const beforeReplay = said.length
  await page.keyboard.press('a')
  await expect.poll(() => said.length).toBe(beforeReplay + 1)
  expect(said[beforeReplay]).toContain(clip)
})
