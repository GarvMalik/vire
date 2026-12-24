/** Phase 8.2b E2E: Teach Wave -> Mixed Quiz -> FSRS graduation, pronunciation visibility/anti-spoiler, and WCAG 2.2 AA (Light & Dark). */
import { clean } from './clean'
import {
  answer,
  expect,
  gotoReady,
  grades,
  logs,
  openReview,
  PICKED,
  prompt,
  query,
  reveal,
  start,
  startUnintroduced,
  teachCard,
  test,
  type Card,
} from './helpers'

test('R8.2b Teach Wave -> Mixed Quiz -> FSRS graduation, K immediate test, and B bury without FSRS pollution', async ({ page, part }) => {
  const app = await part({
    items: [
      { find: (n) => n.key === 'en.slang-british-daily.mate' },
      { find: (n) => n.key === 'en.slang-british-daily.cheers' },
      { find: (n) => n.key === 'en.slang-british-daily.cuppa' },
      { find: (n) => n.key === 'en.slang-british-daily.bloke' },
      { find: (n) => n.key === 'en.slang-british-daily.quid' },
      { find: (n) => n.key === 'en.slang-british-daily.fiver' },
    ],
  })
  // Increase English newPerDay to 6 so all 6 unseen items queue into two waves of 3.
  await gotoReady(page, `${app.url}/settings`)
  await expect(page.getByLabel('Introduce new items before testing')).toBeChecked()
  await page.getByLabel('Decks', { exact: true }).fill('6')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()

  startUnintroduced(app, `${PICKED}, English`)
  await gotoReady(page, `${app.url}/review`)

  // Wave 1, Item 1: Teach card appears with pronunciation, zero answer input, zero 1-4 grade buttons.
  await expect(teachCard(page)).toBeVisible()
  await expect(page.getByText(/New item .* 1 of 3 to learn/)).toBeVisible()
  await expect(teachCard(page).getByLabel('Pronunciation')).toBeVisible()
  await expect(grades(page)).toHaveCount(0)

  // Advance item 1 via Space ("Got it, test me next") -> 0 review_logs written.
  await page.keyboard.press('Space')
  await expect(page.getByText(/New item .* 2 of 3 to learn/)).toBeVisible()
  expect(logs(app.dir)).toHaveLength(0)

  // Item 2 via K ("I already know this") -> jumps straight to quiz prompt for item 2!
  await page.keyboard.press('k')
  await expect(prompt(page)).toBeVisible()
  await expect(teachCard(page)).toHaveCount(0)

  // Reveal and grade Good -> resumes Teach item 3 of 3 in Wave 1.
  await reveal(page)
  await page.keyboard.press('3')
  await expect(teachCard(page)).toBeVisible()
  await expect(page.getByText(/New item .* 3 of 3 to learn/)).toBeVisible()
  expect(logs(app.dir)).toHaveLength(1)

  // Advance item 3 via Enter -> enters mixed Wave 1 retrieval quiz (no Teach card).
  await page.keyboard.press('Enter')
  await expect(prompt(page)).toBeVisible()
  await expect(teachCard(page)).toHaveCount(0)

  // Grade remaining 2 Wave 1 cards -> Wave 2 Teach (1 of 3) starts automatically!
  for (let i = 0; i < 2; i++) {
    await reveal(page)
    await page.keyboard.press('3')
    if (i === 0) await expect(prompt(page)).toBeVisible()
  }
  await expect(teachCard(page)).toBeVisible()
  await expect(page.getByText(/New item .* 1 of 3 to learn/)).toBeVisible()
  expect(logs(app.dir)).toHaveLength(3)

  // Bury Wave 2 item 1 via B ("Bury until tomorrow"): leaves introduced_at NULL and removes it from today's wave.
  const buriedLemma = (await teachCard(page).getByRole('heading', { level: 2 }).innerText()).trim()
  await page.keyboard.press('b')
  await expect(teachCard(page)).toBeVisible()
  await expect(teachCard(page).getByRole('heading', { level: 2 })).not.toHaveText(buriedLemma)
  const buriedRow = query<{ introduced_at: number | null; buried_until_day: string | null }>(
    app.dir,
    `SELECT n.introduced_at, c.buried_until_day FROM notes n JOIN cards c ON c.note_id = n.id WHERE n.lemma = '${buriedLemma.replaceAll("'", "''")}' LIMIT 1`,
  )[0]
  expect(buriedRow?.introduced_at).toBeNull()
  expect(buriedRow?.buried_until_day).not.toBeNull()
})

test('R8.2b.5 Pronunciation appears on recognition flip & /note/:id, and NEVER spoils typed/listen/decide before reveal', async ({ page, part }) => {
  const only = (mode: Card['mode']) => ({
    find: (n: { kind: string; lemma: string; cards: Card[] }) =>
      n.kind === 'word' && n.lemma.split(/\s+/).length <= 4 && n.cards.some((c) => c.mode === mode),
    cards: (c: Card) => c.mode === mode,
  })
  const app = await part({
    items: [
      { find: (n) => n.key === 'fi.pack.housing.pankki' || (n.key.startsWith('fi.') && n.kind === 'word' && n.cards.some((c) => c.mode === 'flip' && c.prompt.text === n.lemma)), cards: (c) => c.mode === 'flip' },
      only('typed'),
      only('listen'),
      only('decide'),
    ],
  })
  start(app, PICKED)

  // Check /note/:id displays Pronunciation for a Finnish word.
  const noteId = query<{ id: string }>(app.dir, "SELECT id FROM notes WHERE kind = 'word' LIMIT 1")[0]!.id
  await gotoReady(page, `${app.url}/words/${noteId}`)
  await expect(page.getByLabel('Pronunciation').first()).toBeVisible()

  // Walk through the cards in review and enforce anti-spoiler rules before reveal.
  await openReview(page, app.url)
  let checkedFlip = false
  let checkedActive = 0
  for (let i = 0; i < 4; i++) {
    const modeLabel = (await page.locator('main p').nth(1).innerText()).toLowerCase()
    const pronBefore = await prompt(page).getByLabel('Pronunciation').count()
    if (modeLabel.includes('recall')) {
      expect(pronBefore).toBe(1)
      checkedFlip = true
    } else if (modeLabel.includes('typed') || modeLabel.includes('listening') || modeLabel.includes('decision')) {
      expect(pronBefore).toBe(0)
      checkedActive++
    }
    await reveal(page)
    await expect(answer(page)).toBeVisible()
    await page.keyboard.press('3')
    if (i < 3) await expect(prompt(page)).toBeVisible()
  }
  expect(checkedFlip).toBe(true)
  expect(checkedActive).toBeGreaterThanOrEqual(2)
})

for (const scheme of ['light', 'dark'] as const) {
  test(`R8.2b WCAG 2.2 AA on Teach card, Pronunciation, and Settings toggle: ${scheme}`, async ({ page, part }) => {
    await page.emulateMedia({ colorScheme: scheme })
    const app = await part({
      items: [
        { find: (n) => n.key === 'en.slang-british-daily.knackered' || n.key === 'en.slang-british.knackered' },
        { find: (n) => n.key === 'en.slang-british-daily.cuppa' },
      ],
    })
    startUnintroduced(app, `${PICKED}, English`)
    await gotoReady(page, `${app.url}/review`)
    await expect(teachCard(page)).toBeVisible()
    await expect(teachCard(page).getByLabel('Pronunciation')).toBeVisible()
    await clean(page, `teach card (${scheme})`)

    await gotoReady(page, `${app.url}/settings`)
    await expect(page.getByLabel('Introduce new items before testing')).toBeVisible()
    await clean(page, `settings teach toggle (${scheme})`)
  })
}
