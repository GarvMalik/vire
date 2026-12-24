/** Journey (c), REQ-007 and REQ-008: a wrong answer, the drawer, the way on and every way back, then a card that keeps slipping. */
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Page } from '@playwright/test'
import { clean } from './clean'
import { answer, answerWith, asked, choices, createApp, DAY, drawer, drawerField, expect, field, finished, grades, gradeSaved, gotoReady, isGrade, logs, openReview, partOfCourse, PICKED, pressUntil, prompt, query, reveal, schedule, skip, start, test, undoButton, type App, type Card } from './helpers'

type Step = { cause: string | null; kind: string | null; retry: string | null; ok: number | null; skipped: number; rating: number; slip: number; undone: number }
const steps = (app: App) =>
  query<Step>(
    app.dir,
    `SELECT r.cause, r.error_kind AS kind, r.retry_text AS retry, r.retry_ok AS ok, r.skipped, l.rating, l.slip, l.rolled_back_at IS NOT NULL AS undone
     FROM remediations r JOIN review_logs l ON l.id = r.review_log_id ORDER BY r.id`,
  )
const cause = (page: Page) => page.getByRole('group', { name: 'What happened?' })
const GAP = 'I’m unsure of the rule'
const SLIP = 'A slip, I know this'
const RULE = 'closes the last syllable of the stem'

/** The first starter card: Kirja on ___ (pöytä). */
async function wrong(page: Page, app: App) {
  await openReview(page, app.url)
  await expect(prompt(page)).toContainText('Kirja on')
  await answerWith(page, 'pöytällä')
  await expect(drawer(page)).toBeVisible()
}

test('REQ-007 wrong answer, gap in the rule, a second mistake, the right form, next card: by keyboard alone', async ({ page, app }) => {
  await wrong(page, app)
  // Saved already, and what was written stands above what was expected, with the change named in words.
  expect(logs(app.dir).map((l) => l.rating)).toEqual([1])
  const compare = drawer(page).getByRole('region', { name: 'What was expected' })
  await expect(compare).toBeFocused()
  const text = await compare.innerText()
  expect(text.indexOf('pöytällä')).toBeGreaterThan(-1)
  expect(text.indexOf('pöytällä')).toBeLessThan(text.indexOf('pöydällä'))
  await expect(compare).toContainText('t→d')
  await expect(drawer(page)).not.toContainText(RULE)
  await expect(drawerField(page)).toHaveCount(0)

  const saved = schedule(app.dir)
  await pressUntil(page, '2', () => expect(drawer(page)).toContainText(RULE, { timeout: 100 }))
  await expect(cause(page).getByRole('button', { name: GAP })).toHaveAttribute('aria-pressed', 'true')
  await expect(drawerField(page)).toBeFocused()
  await expect(drawer(page)).toContainText('Kirja on')

  await page.keyboard.type('pöydässä')
  await page.keyboard.press('Enter')
  await expect(drawer(page)).toContainText('This is the inessive')
  await expect(drawerField(page)).toHaveValue('pöydässä')
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type('pöydällä')
  await page.keyboard.press('Enter')
  await expect(drawer(page)).toHaveCount(0)
  await expect(prompt(page)).not.toContainText('Kirja on')
  await expect(field(page)).toBeFocused()

  // The corrected answer is recorded, is not a review, and moves nothing.
  expect(steps(app)).toEqual([{ cause: 'gap', kind: 'gradation', retry: 'pöydällä', ok: 1, skipped: 0, rating: 1, slip: 0, undone: 0 }])
  expect(schedule(app.dir)).toEqual(saved)
  expect(logs(app.dir)).toHaveLength(1)
})

test('REQ-007 a slip on a typed answer becomes Hard, counts as a slip, and the step can be skipped', async ({ page, app }) => {
  await wrong(page, app)
  await pressUntil(page, '1', () => expect(drawer(page)).toContainText('Counted as Hard instead.', { timeout: 100 }))
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([
    [1, 1],
    [2, 0],
  ])
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('Graded Hard')
  expect(steps(app)).toEqual([{ cause: 'slip', kind: 'gradation', retry: null, ok: null, skipped: 1, rating: 2, slip: 1, undone: 0 }])
  // Not a successful recall (Definitions).
  expect(query<{ n: number }>(app.dir, 'SELECT max(success_days) AS n FROM cards')[0]?.n).toBe(0)
})

test('REQ-007 "My answer was right" takes the grade back and leaves the grading to the user', async ({ page, app }) => {
  const before = await (async () => {
    await openReview(page, app.url)
    return schedule(app.dir)
  })()
  await wrong(page, app)
  await drawer(page).getByRole('button', { name: 'My answer was right' }).press('Enter')
  await expect(drawer(page)).toHaveCount(0)
  await expect(grades(page)).toBeVisible()
  await expect(answer(page)).toContainText('pöytällä')
  await expect(page.getByText(/suggested/)).toHaveCount(0)
  expect(schedule(app.dir)).toEqual(before)
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([[1, 1]])
  await page.keyboard.press('3')
  await expect(undoButton(page)).toBeVisible()
  await expect(drawer(page)).toHaveCount(0)
  expect(logs(app.dir).filter((l) => !l.undone).map((l) => l.rating)).toEqual([3])
})

test('REQ-002 REQ-007 undo from every point of the step brings the card back exactly as it was', async ({ page, app }) => {
  await openReview(page, app.url)
  const before = schedule(app.dir)
  const points: [string, () => Promise<unknown>][] = [
    ['the drawer has just opened', () => Promise.resolve()],
    ['called a slip', () => cause(page).getByRole('button', { name: SLIP }).click().then(() => expect(drawer(page)).toContainText('Counted as Hard'))],
    ['called a gap', () => cause(page).getByRole('button', { name: GAP }).click().then(() => expect(drawer(page)).toContainText(RULE))],
    ['a second wrong answer', async () => {
      await cause(page).getByRole('button', { name: GAP }).click()
      await drawerField(page).fill('pöydässä')
      await page.keyboard.press('Enter')
      await expect(drawer(page)).toContainText('This is the inessive')
    }],
    ['skipped', () => skip(page)],
    ['a slip, then skipped', async () => {
      await cause(page).getByRole('button', { name: SLIP }).click()
      await expect(drawer(page)).toContainText('Counted as Hard')
      await skip(page)
    }],
    ['corrected', async () => {
      await cause(page).getByRole('button', { name: GAP }).click()
      await drawerField(page).fill('pöydällä')
      await page.keyboard.press('Enter')
      await expect(drawer(page)).toHaveCount(0)
    }],
  ]
  for (const [point, reach] of points) {
    await answerWith(page, 'pöytällä')
    await expect(drawer(page)).toBeVisible()
    await reach()
    await undoButton(page).press('Enter')
    await expect(page.getByText('Grade undone.')).toBeVisible()
    await expect(drawer(page), point).toHaveCount(0)
    await expect(prompt(page), point).toContainText('Kirja on')
    await expect(field(page), point).toHaveValue('')
    await expect(answer(page), point).toHaveCount(0)
    expect(schedule(app.dir), point).toEqual(before)
    expect(logs(app.dir).every((l) => l.undone), point).toBe(true)
  }
})

test('REQ-002 REQ-007 a wrong answer whose save fails stays, and the same Again opens the drawer once it is sent', async ({ page, app }) => {
  await openReview(page, app.url)
  await page.route(/\/_serverFn\//, (route) => (isGrade(route.request()) ? route.abort() : route.continue()))
  await answerWith(page, 'pöytällä')
  await expect(page.getByRole('status')).toContainText('Again is not saved yet')
  await expect(page.getByRole('button', { name: /^Again.*chosen/ })).toBeVisible()
  await expect(drawer(page)).toHaveCount(0)
  await page.unroute(/\/_serverFn\//)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(drawer(page)).toBeVisible()
  expect(logs(app.dir).map((l) => l.rating)).toEqual([1])
  // The same for the slip: sent twice, counted once.
  let lost = false
  await page.route(/\/_serverFn\//, async (route) => {
    if (!lost && (route.request().postData() ?? '').includes('replacementId')) {
      lost = true
      await route.fetch()
      return route.abort()
    }
    return route.continue()
  })
  await cause(page).getByRole('button', { name: SLIP }).click()
  await expect(drawer(page).getByRole('alert')).toContainText('Your choice is not saved yet')
  await drawer(page).getByRole('button', { name: 'Try again' }).click()
  await expect(drawer(page)).toContainText('Counted as Hard')
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([
    [1, 1],
    [2, 0],
  ])
})

test('REQ-007 a wrong choice and a rewrite: a slip is noted and leaves the grade', async ({ page, part }) => {
  const only = (mode: Card['mode']) => ({ find: (n: { cards: Card[] }) => n.cards.some((c) => c.mode === mode), cards: (c: Card) => c.mode === mode })
  const app = await part({ items: [only('decide'), only('upgrade')] })
  start(app, PICKED)
  await openReview(page, app.url)
  const card = await asked(page, app)
  const texts = await choices(page).getByRole('button').allInnerTexts()
  await choices(page).getByRole('button').nth(texts.findIndex((t) => !t.endsWith(card.display))).press('Enter')
  await expect(drawer(page)).toContainText('You chose')
  await cause(page).getByRole('button', { name: SLIP }).press('Enter')
  await expect(drawer(page)).toContainText('Noted as a slip.')
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([[1, 0]])
  await drawer(page).getByRole('list', { name: 'Choose it again' }).getByRole('button', { name: card.display }).press('Enter')
  await expect(drawer(page)).toHaveCount(0)
  await expect.poll(async () => (await asked(page, app)).mode).toBe('upgrade')

  await page.keyboard.type('My version')
  await page.keyboard.press('Enter')
  await pressUntil(page, '1', () => expect(drawer(page)).toBeVisible({ timeout: 100 }))
  await expect(drawer(page).getByRole('button', { name: 'My answer was right' })).toHaveCount(0)
  await cause(page).getByRole('button', { name: GAP }).press('Enter')
  await drawer(page).getByRole('button', { name: 'Next card' }).press('Enter')
  await expect(drawer(page)).toHaveCount(0)
  expect(logs(app.dir).map((l) => [l.rating, l.undone])).toEqual([
    [1, 0],
    [1, 0],
  ])
})

type Row = { id: string; misses: number; leech: number; reformulated: number; suspended: number; state: number; due: number; version: number }
const cards = (app: App) =>
  query<Row>(app.dir, 'SELECT id, misses, leech_at IS NOT NULL AS leech, reformulated_at IS NOT NULL AS reformulated, suspended_at IS NOT NULL AS suspended, state, due_at AS due, version FROM cards ORDER BY place, id')

test('REQ-008 four cards missed five times come to the wizard, and all four changes work without a key', async ({ page, part }) => {
  test.setTimeout(90_000)
  const app = await part({ items: Array.from({ length: 4 }, () => ({ find: (n) => n.cards.length === 1 && n.cards[0]?.mode === 'typed', cards: () => true })) })
  start(app, PICKED)
  await openReview(page, app.url)
  for (let i = 0; i < 4; i++) {
    await reveal(page)
    await gradeSaved(page, '4')
  }
  await expect(finished(page)).toBeVisible()

  // A lapse on each of five days. Relearned the same day.
  for (let miss = 1; miss <= 5; miss++) {
    const wait = Math.max(...cards(app).map((c) => c.due)) - app.now()
    await app.later(Math.max(DAY, wait + DAY))
    await openReview(page, app.url)
    if (miss < 5) await expect(page.getByText(/keeps? slipping/)).toHaveCount(0)
    while (await prompt(page).count()) {
      const card = await asked(page, app)
      const before = cards(app).find((c) => c.id === card.id)
      if (before?.state === 2) {
        await answerWith(page, `väärin ${miss}`)
        await expect(drawer(page)).toBeVisible()
        await skip(page)
      } else {
        await answerWith(page, card.display)
        await expect(grades(page)).toBeVisible()
        await gradeSaved(page, '4')
      }
      await expect(undoButton(page)).toBeVisible()
    }
    expect(cards(app).map((c) => c.misses)).toEqual([miss, miss, miss, miss])
    expect(cards(app).map((c) => c.leech)).toEqual(Array(4).fill(miss === 5 ? 1 : 0))
  }

  await expect(finished(page)).toBeVisible()
  await expect(page.getByText('4 cards keep slipping.')).toBeVisible()
  await page.getByRole('link', { name: 'Change how they ask' }).press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Cards that keep slipping' })).toBeVisible()
  await expect(page.getByText('4 to look at')).toBeVisible()
  await expect(page.locator('main')).toContainText('missed 5 times')
  for (const n of [1, 2, 3, 4, 5]) await expect(page.locator('main')).toContainText(`väärin ${n}`)
  const schedules = schedule(app.dir)

  // Split.
  await page.keyboard.press('1')
  await page.getByRole('button', { name: 'Suggest', exact: true }).press('Enter')
  await expect(page.locator('main').getByRole('alert')).toContainText(/key/)
  await page.getByRole('button', { name: 'Save 2 cards' }).press('Enter')
  await expect(page.locator('main').getByRole('alert')).toContainText('ask the same thing')
  await page.getByRole('group', { name: 'New card 1' }).getByRole('textbox', { name: 'Instruction' }).fill('The first half')
  await page.getByRole('group', { name: 'New card 2' }).getByRole('textbox', { name: 'Instruction' }).fill('The second half')
  await page.getByRole('button', { name: 'Save 2 cards' }).press('Enter')
  await expect(page.getByText('3 to look at')).toBeVisible()

  // A contrasting cue.
  await page.keyboard.press('2')
  await page.getByRole('textbox', { name: 'Cue' }).fill('not the other one')
  await page.keyboard.press('Enter')
  await expect(page.getByText('2 to look at')).toBeVisible()

  // An example of one's own. Left once with Esc, which saves nothing.
  await page.keyboard.press('3')
  await expect(page.getByRole('textbox', { name: 'Sentence in standard Finnish' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /Attach a personal example/ })).toBeFocused()
  await page.keyboard.press('3')
  await page.keyboard.type('Tämä on oma esimerkkini.')
  await page.getByRole('button', { name: 'Save change' }).press('Enter')
  await expect(page.getByText('1 to look at')).toBeVisible()

  // Suspend.
  await page.keyboard.press('4')
  await expect(page.getByRole('button', { name: 'Suspend card' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('That was the last one.')).toBeVisible()

  const after = cards(app)
  const old = after.filter((c) => schedules.some((s) => s.id === c.id))
  const made = after.filter((c) => !old.includes(c))
  expect(old.map((c) => [c.misses, c.leech, c.reformulated])).toEqual(Array(4).fill([0, 0, 1]))
  expect(old.filter((c) => c.suspended)).toHaveLength(2)
  expect(made).toHaveLength(2)
  expect(made.every((c) => c.state === 0 && !c.suspended)).toBe(true)
  const texts = query<{ prompt: string; answer: string }>(app.dir, 'SELECT prompt, answer FROM cards')
  expect(texts.filter((t) => t.prompt.includes('not the other one'))).toHaveLength(1)
  expect(texts.filter((t) => t.answer.includes('Tämä on oma esimerkkini.'))).toHaveLength(1)
  // What was changed in text keeps its schedule: only the count starts again.
  const same = (rows: Record<string, unknown>[]) => rows.map((r) => ({ ...r, misses: 0, leech_at: null }))
  expect(same(schedule(app.dir).filter((s) => schedules.some((o) => o.id === s.id)))).toEqual(same(schedules))
  await page.goto(app.url)
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.getByText(/keeps? slipping/)).toHaveCount(0)

  // Both cards that were put away can be found, and brought back from either place.
  await gotoReady(page, `${app.url}/memory`)
  const list = page.getByRole('region', { name: 'Suspended cards' })
  const back = list.getByRole('button', { name: /^Bring back/ })
  await expect(back).toHaveCount(2)
  await clean(page, 'memory with suspended cards')
  await back.first().press('Enter')
  await expect(back).toHaveCount(1)
  await expect(list.getByRole('status')).toContainText('is back in your reviews')
  await expect(list.getByRole('heading')).toBeFocused()
  await list.getByRole('link').press('Enter')
  await expect(page.getByText('Suspended: not reviewed until you bring it back.')).toBeVisible()
  await clean(page, 'an item with a suspended card')
  await page.getByRole('button', { name: /^Bring back/ }).press('Enter')
  await expect(page.getByText(/^Card \d is back in your reviews\.$/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Bring back/ })).toHaveCount(0)
  expect(cards(app).filter((c) => c.suspended)).toEqual([])
  expect(same(schedule(app.dir).filter((s) => schedules.some((o) => o.id === s.id)))).toEqual(same(schedules))
})

test('REQ-010 after an edit the new answer counts and the old one does not', async ({ page, app }) => {
  // The database is there once a card is.
  await openReview(page, app.url)
  const [card] = query<{ id: string; note: string; answer: string }>(app.dir, "SELECT id, note_id AS note, answer FROM cards WHERE json_extract(prompt, '$.text') LIKE 'Kirja on%'")
  expect(card?.answer).toContain('"lemma":"pöytä"')
  await gotoReady(page, `${app.url}/words/${card?.note}`)
  await page.getByRole('button', { name: /^Edit card/ }).first().press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Edit card' })
  await dialog.getByRole('textbox', { name: 'Answer', exact: true }).fill('lattialla')
  await dialog.getByRole('button', { name: 'Save card' }).press('Enter')
  await expect(dialog).toHaveCount(0)

  await openReview(page, app.url)
  await expect(prompt(page)).toContainText('Kirja on')
  await answerWith(page, 'pöydällä')
  await expect(drawer(page)).toBeVisible()
  await expect(drawer(page)).toContainText('lattialla')
  await drawer(page).getByRole('button', { name: /My answer was right/ }).press('Enter')
  await expect(drawer(page)).toHaveCount(0)
  await openReview(page, app.url)
  await answerWith(page, 'lattialla')
  await expect(answer(page)).toContainText(/Matches/)
})

for (const [name, key, said] of [
  ['a gap', '2', RULE],
  ['a slip', '1', 'Counted as Hard instead.'],
] as const)
  test(`REQ-010 a card can be edited from the panel after ${name}, and the panel goes on`, async ({ page, app }) => {
    await wrong(page, app)
    await pressUntil(page, key, () => expect(drawer(page)).toContainText(said, { timeout: 100 }))
    await drawer(page).getByRole('button', { name: /^Edit card/ }).press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Edit card' })
    await dialog.getByRole('textbox', { name: 'Rule note' }).fill('My own rule about tables.')
    await dialog.getByRole('button', { name: 'Save card' }).press('Enter')
    await expect(dialog).toHaveCount(0)
    await expect(drawer(page)).toBeVisible()
    expect(query<{ n: number }>(app.dir, "SELECT count(*) AS n FROM cards WHERE answer LIKE '%My own rule about tables.%'")[0]?.n).toBe(1)
  })

test.describe('R7.3.4 after a gap in the rule', () => {
  const TITLE = 'Total or partitive: the four-step decision'
  type Rule = { sections?: { heading: string; items?: string[] }[] }
  /** The section that explains the card on screen, from the database. */
  const sectionOf = (app: App, note: string) => {
    const { body, item } = query<{ body: string; item: string }>(app.dir, `SELECT o.body, n.content_key AS item FROM notes n JOIN collection_notes c ON c.note_id = n.id JOIN collections o ON o.id = c.collection_id WHERE n.id = '${note}'`)[0]!
    const { sections = [] } = JSON.parse(body) as Rule
    const at = sections.findIndex((s) => s.items?.includes(item))
    return { at: at + 1, heading: sections[at]?.heading ?? '' }
  }
  /** Only the typed cards of the chapter, so that each can be answered wrong. */
  async function decision(part: (choice: { chapters: string[] }) => Promise<App>): Promise<App> {
    const app = await part({ chapters: ['fi.object.decision'] })
    start(app, TITLE)
    const db = new DatabaseSync(join(app.dir, 'vire.db'))
    db.exec(`UPDATE cards SET suspended_at = 1 WHERE mode <> 'typed' OR json_extract(prompt, '$.options') IS NOT NULL`)
    db.close()
    return app
  }
  async function unsure(page: Page, app: App) {
    const card = await asked(page, app)
    await answerWith(page, 'xyz')
    await expect(drawer(page)).toBeVisible()
    await pressUntil(page, '2', () => expect(drawerField(page)).toBeVisible({ timeout: 100 }))
    return card
  }
  const extra = (page: Page) => drawer(page).getByRole('region', { name: /^(A new sentence from the same section|Practise this rule)$/ })

  test('R7.3.4 the same answer once more, then a new sentence of that rule, by keyboard, and nothing about it is kept', async ({ page, part }) => {
    const app = await decision(part)
    await openReview(page, app.url)
    const card = await unsure(page, app)
    await expect(extra(page)).toHaveCount(0)
    await drawerField(page).fill(card.accept[0]!)
    await page.keyboard.press('Enter')
    await expect(extra(page)).toBeVisible()
    await expect(extra(page).getByRole('textbox')).toBeFocused()
    const before = { cards: schedule(app.dir), logs: logs(app.dir), steps: steps(app) }
    expect(before.steps).toEqual([{ cause: 'gap', kind: before.steps[0]?.kind ?? null, retry: card.accept[0], ok: 1, skipped: 0, rating: 1, slip: 0, undone: 0 }])
    await page.keyboard.type('xyz')
    await page.keyboard.press('Enter')
    await expect(extra(page).getByRole('status')).toContainText('xyz is not the form that fits here.')
    await extra(page).getByRole('button', { name: 'Show answer' }).press('Enter')
    await extra(page).getByRole('button', { name: 'Next card' }).press('Enter')
    await expect(drawer(page)).toHaveCount(0)
    await expect(prompt(page)).toBeVisible()
    expect((await asked(page, app)).id).not.toBe(card.id)
    expect({ cards: schedule(app.dir), logs: logs(app.dir), steps: steps(app) }).toEqual(before)

    // Escape leaves the new sentence out.
    const second = await unsure(page, app)
    await drawerField(page).fill(second.accept[0]!)
    await page.keyboard.press('Enter')
    await expect(extra(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(drawer(page)).toHaveCount(0)
  })

  test('R7.3.4 REQ-017 on a phone the new sentence, its field and its button are in view', async ({ page, part }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const app = await decision(part)
    await openReview(page, app.url)
    const card = await unsure(page, app)
    await drawerField(page).fill(card.accept[0]!)
    await page.keyboard.press('Enter')
    for (const part of [extra(page).getByRole('heading'), extra(page).getByRole('textbox'), extra(page).getByRole('button', { name: 'Check' })]) await expect(part).toBeInViewport({ ratio: 1 })
  })

  test('R7.3.4 the link opens the section that explains the card, and the way back leads to the same card', async ({ page, part }) => {
    const app = await decision(part)
    await openReview(page, app.url)
    const card = await unsure(page, app)
    const section = sectionOf(app, card.note)
    await drawer(page).getByRole('link', { name: `Read the rule: ${section.heading}` }).click()
    await expect(page).toHaveURL(new RegExp(`/finnish/[^/]+#section-${section.at}$`))
    const heading = page.getByRole('heading', { name: section.heading })
    await expect(heading).toBeFocused()
    await expect(heading).toBeInViewport()
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(drawer(page)).toBeVisible()
    await expect(drawer(page).getByRole('region', { name: 'What was expected' })).toContainText('xyz')
    await expect(cause(page).getByRole('button', { name: GAP })).toHaveAttribute('aria-pressed', 'true')
    // It works on from where it was, and undo still means this card.
    await page.keyboard.press('ControlOrMeta+Z')
    await expect(drawer(page)).toHaveCount(0)
    expect((await asked(page, app)).id).toBe(card.id)
    expect(logs(app.dir).map((l) => l.undone)).toEqual([1])
  })

  test('R7.3.4 REQ-007 the way back keeps what was typed, after a link on the page too, and brings the card as it is now', async ({ page, part }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const app = await decision(part)
    await openReview(page, app.url)
    const card = await unsure(page, app)
    const { heading } = sectionOf(app, card.note)
    const read = () => drawer(page).getByRole('link', { name: `Read the rule: ${heading}` }).click()
    const back = () => page.getByRole('link', { name: 'Back', exact: true }).click()
    await drawerField(page).fill('puoli')
    await read()
    await page.getByRole('navigation', { name: 'On this page' }).getByRole('link', { name: 'Build the sentence' }).click()
    await expect(page).toHaveURL(/#build$/)
    await expect(page.getByRole('heading', { name: 'Build the sentence' })).toBeFocused()
    await back()
    await expect(drawerField(page)).toHaveValue('puoli')

    // Edited while the rule was open, as from another tab.
    await read()
    await expect(page.getByRole('heading', { name: heading })).toBeFocused()
    const db = new DatabaseSync(join(app.dir, 'vire.db'))
    db.prepare(`UPDATE cards SET version = version + 1, answer = json_set(answer, '$.display', 'muuttunut', '$.accept', json('["muuttunut"]')) WHERE id = ?`).run(card.id)
    await back()
    await expect(drawer(page).getByRole('region', { name: 'What was expected' })).toContainText('muuttunut')
    await drawerField(page).fill('muuttunut')
    await page.keyboard.press('Enter')
    await expect(extra(page)).toBeVisible()

    // Suspended meanwhile: the panel does not come back, and the review goes on.
    await read()
    await expect(page.getByRole('heading', { name: heading })).toBeFocused()
    db.prepare('UPDATE cards SET suspended_at = 1 WHERE id = ?').run(card.id)
    db.close()
    await back()
    await expect(prompt(page)).toBeVisible()
    await expect(drawer(page)).toHaveCount(0)
    expect(logs(app.dir)).toHaveLength(1)
  })

  test('REQ-015 the builder, the rule and the new sentence work when neither the browser nor the server can reach anything', async ({ page }) => {
    const content = partOfCourse({ chapters: ['fi.object.decision'] })
    const tried = join(content, 'tried.txt')
    const app = await createApp(content, undefined, { env: { VIRE_E2E_TRIED: tried }, imports: ['./tests/e2e/no-network.ts'] })
    try {
      const outside: string[] = []
      page.on('request', (r) => !r.url().startsWith(app.url) && outside.push(r.url()))
      await page.route((url) => url.origin !== app.url, (route) => route.abort())
      // The first thing that is asked of the database opens it, and that loads the content.
      expect((await fetch(`${app.url}/export/csv`)).ok).toBe(true)
      await decision(() => Promise.resolve(app))
      await openReview(page, app.url)
      const card = await unsure(page, app)
      await drawerField(page).fill(card.accept[0]!)
      await page.keyboard.press('Enter')
      await expect(extra(page).getByRole('textbox')).toBeVisible()
      await drawer(page).getByRole('link', { name: /^Read the rule/ }).click()
      const builder = page.getByRole('region', { name: 'Build the sentence' })
      await builder.getByRole('group', { name: 'Pieces' }).getByRole('button').first().click()
      await builder.getByRole('button', { name: 'Show answer' }).click()
      await expect(builder).toContainText('Emme myy asuntoa vielä.')
      expect(outside).toEqual([])
      expect(existsSync(tried)).toBe(false)
    } finally {
      await app.remove()
      rmSync(content, { recursive: true, force: true })
    }
  })

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`R7.3.4 REQ-025 a third card with the same rule brings the offer to practise, and it is clean: ${colorScheme}`, async ({ page, part }) => {
      test.setTimeout(60_000)
      await page.emulateMedia({ colorScheme })
      const app = await decision(part)
      // The cards of one section only.
      const all = query<{ note: string }>(app.dir, 'SELECT DISTINCT note_id AS note FROM cards WHERE suspended_at IS NULL')
      const kept = all.filter(({ note }) => sectionOf(app, note).at === 1).map(({ note }) => `'${note}'`)
      expect(kept.length).toBeGreaterThanOrEqual(3)
      const db = new DatabaseSync(join(app.dir, 'vire.db'))
      db.exec(`UPDATE cards SET suspended_at = 1 WHERE note_id NOT IN (${kept.join()})`)
      db.close()
      await openReview(page, app.url)
      const seen = new Set<string>()
      while (seen.size < 3) {
        const card = await unsure(page, app)
        seen.add(card.id)
        await drawerField(page).fill(card.accept[0]!)
        await page.keyboard.press('Enter')
        await expect(extra(page)).toBeVisible()
        const offer = extra(page).getByRole('button', { name: 'Practise this rule' })
        await expect(offer).toHaveCount(seen.size < 3 ? 0 : 1)
        if (seen.size < 3) await page.keyboard.press('Escape')
      }
      await clean(page, 'the new sentence with the offer')
      await extra(page).getByRole('button', { name: 'Practise this rule' }).click()
      await expect(extra(page)).toContainText(/1 of [2-5]\./)
      await clean(page, 'practising the rule')
      const saved = { cards: schedule(app.dir), logs: logs(app.dir) }
      for (let i = 0; i < 5; i++) {
        await extra(page).getByRole('button', { name: 'Show answer' }).click()
        const next = extra(page).getByRole('button', { name: /^Next (sentence|card)$/ })
        const last = (await next.innerText()) === 'Next card'
        await next.click()
        if (last) break
      }
      await expect(drawer(page)).toHaveCount(0)
      expect({ cards: schedule(app.dir), logs: logs(app.dir) }).toEqual(saved)
    })
  }
})
