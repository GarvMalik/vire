/**
 * Phase 8.4 E2E: Actionable Memory Diagnostics & 7-day dismiss, Retention vs. Workload preview table,
 * Leech triage (semi-leech count, inline personal cue edit, 7-day cool-off bury),
 * 2-second Capture Inbox + offline Voikko pre-fill + URL prefill,
 * Calm Exam-Date Readiness Planner, Hands-Free Audio Drill, and WCAG 2.2 AA (Light & Dark).
 */
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { clean } from './clean'
import { expect, gotoReady, query, test } from './helpers'

test('R8.4.1 & R8.4.4 Memory diagnostics strip with 7-day dismiss, Retention workload table, and Exam readiness planner', async ({ page, lived }) => {
  // Memory diagnostic strip renders on studied profile and dismisses cleanly for 7 days across reloads.
  await gotoReady(page, `${lived.url}/memory`)
  const strip = page.getByRole('region', { name: 'Memory guidance' })
  await expect(strip).toBeVisible()
  await strip.getByRole('button', { name: 'Dismiss for 7 days' }).click()
  await expect(strip).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Memory' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Memory guidance' })).toHaveCount(0)

  // Settings -> Memory shows Retention vs. daily workload comparison table (85%, 90%, 93%, 95%).
  await gotoReady(page, `${lived.url}/settings?tab=memory`)
  await expect(page.getByText('Retention vs. daily workload')).toBeVisible()
  const table = page.locator('table').filter({ hasText: '85%' }).first()
  await expect(table).toContainText('85%')
  await expect(table).toContainText('90%')
  await expect(table).toContainText('93%')
  await expect(table).toContainText('95%')

  // Settings -> Study optional Exam readiness target surfaces quiet Exam readiness strip on /memory.
  await gotoReady(page, `${lived.url}/settings?tab=study`)
  await page.getByRole('button', { name: /Exam readiness/ }).click()
  await page.getByLabel('Target exam date').fill('2027-06-15')
  await page.getByLabel('Exam label').fill('YKI intermediate')
  await page.getByRole('button', { name: 'Save settings' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()

  await gotoReady(page, `${lived.url}/memory`)
  const examStrip = page.getByRole('region', { name: 'Exam readiness' })
  await expect(examStrip).toBeVisible()
  await expect(examStrip).toContainText('YKI intermediate')
  await expect(examStrip).toContainText('2027-06-15')
  await expect(examStrip).toContainText('Projected recall on 2027-06-15')
})

test('R8.4.2 Leech triage shows semi-leech count, saves inline personal cue, and cools off for 7 days', async ({ page, app }) => {
  const cards = query<{ id: string }>(app.dir, 'SELECT id FROM cards LIMIT 2')
  expect(cards.length).toBeGreaterThanOrEqual(2)
  // Seed 1 semi-leech and 1 active leech directly in SQLite.
  const client = createClient({ url: `file:${join(app.dir, 'vire.db')}` })
  try {
    await client.execute({ sql: 'UPDATE cards SET misses = 4, leech_at = NULL WHERE id = ?', args: [cards[0]!.id] })
    await client.execute({ sql: 'UPDATE cards SET misses = 6, leech_at = ? WHERE id = ?', args: [Date.now(), cards[1]!.id] })
  } finally {
    client.close()
  }

  await gotoReady(page, `${app.url}/leeches`)
  await expect(page.getByText(/1 other card has 4\+ misses/)).toBeVisible()

  // Inline personal cue edit saves to the note.
  await page.getByRole('button', { name: 'Edit personal cue' }).click()
  await page.getByRole('textbox', { name: 'Personal cue or mnemonic' }).fill('Remember double vowel length here.')
  await page.getByRole('button', { name: 'Save cue' }).click()
  await expect(page.getByText(/Personal cue saved\./)).toBeVisible()

  // 7-day cool-off buries card without modifying FSRS state.
  await page.getByRole('button', { name: 'Cool off for 7 days' }).click()
  await expect(page.getByText(/Buried for 7 days/)).toBeVisible()
  const buried = query<{ n: number }>(app.dir, 'SELECT count(*) AS n FROM cards WHERE buried_until_day IS NOT NULL')[0]?.n
  expect(buried).toBeGreaterThanOrEqual(1)
})

test('R8.4.3 Capture URL prefill, offline Voikko analysis pre-fill, and 2-second Save to inbox (Cmd/Ctrl+Enter)', async ({ page, app }) => {
  // URL prefill (?text=...&source=...) + offline Voikko BASEFORM/CLASS/SIJAMUOTO pre-fill.
  await gotoReady(page, `${app.url}/capture?text=taloissa&source=Suomi%203`)
  const box = page.getByRole('textbox', { name: 'Word, sentence, concept or link' })
  await expect(box).toHaveValue('taloissa')
  await page.getByRole('button', { name: 'Look it up' }).click()
  await expect(page.getByText(/Finnish analyser:.*talo.*noun.*inessive/)).toBeVisible()
  await expect(page.getByText('Source: Suomi 3', { exact: true })).toBeVisible()
  // Manual form pre-fills lemma 'talo' from Voikko BASEFORM.
  await expect(page.getByRole('textbox', { name: 'Word, phrase or title' })).toHaveValue('talo')
  await page.getByRole('button', { name: 'Discard' }).click()

  // 2-second Save to inbox via Cmd/Ctrl+Enter persists to captures and shows in Inbox.
  await box.fill('kirjastossa')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(page.getByText(/Saved “kirjastossa” to inbox\./)).toBeVisible()
  await expect(box).toHaveValue('')
  await expect(page.getByRole('region', { name: 'Open captures' })).toContainText('kirjastossa')
  const count = query<{ n: number }>(app.dir, "SELECT count(*) AS n FROM captures WHERE raw = 'kirjastossa' AND status = 'pending'")[0]?.n
  expect(count).toBe(1)
})

test('R8.4.5 Hands-free audio drill launches from chapter, switches pause timing, and never changes FSRS schedule', async ({ page, app }) => {
  await gotoReady(page, `${app.url}/finnish`)
  await page.locator('#content a[href^="/finnish/"]').first().click()
  await expect(page.getByRole('link', { name: 'Audio drill (hands-free)' })).toBeVisible()
  await page.getByRole('link', { name: 'Audio drill (hands-free)' }).click()

  await expect(page.getByText('Hands-free audio drill · Schedule unchanged')).toBeVisible()
  const pause8 = page.getByRole('button', { name: '8s' })
  await pause8.click()
  await expect(pause8).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
  expect(query<{ n: number }>(app.dir, 'SELECT count(*) AS n FROM review_logs')[0]?.n).toBe(0)
})

for (const scheme of ['light', 'dark'] as const) {
  test(`R8.4 WCAG 2.2 AA on Memory diagnostics, Settings retention table, Capture inbox, and Audio drill: ${scheme}`, async ({ page, lived }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await gotoReady(page, `${lived.url}/memory`)
    await clean(page, `memory with diagnostics (${scheme})`)
    await gotoReady(page, `${lived.url}/settings?tab=memory`)
    await clean(page, `settings memory retention table (${scheme})`)
    await gotoReady(page, `${lived.url}/capture?text=taloissa&source=Suomi%203`)
    await clean(page, `capture prefill (${scheme})`)
    const colId = query<{ id: string }>(lived.dir, "SELECT id FROM collections WHERE kind = 'chapter' LIMIT 1")[0]!.id
    await gotoReady(page, `${lived.url}/audio-drill?collection=${colId}`)
    await clean(page, `audio drill (${scheme})`)
  })
}
