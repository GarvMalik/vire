/** REQ-023 in the browser: from the key's own time stamp to the frame after the change has been drawn. */
import { execFileSync } from 'node:child_process'
import { createApp, expect, field, logs, openReview, query, test } from './helpers'

const SAMPLES = 210
type Marks = { from: number; what: 'reveal' | 'grade'; reveal: number[]; grade: number[] }

test('REQ-023 with 10,000 cards and 100,000 reviews, 95% of reveals come within 50 ms and of next cards within 100 ms', async ({ page }) => {
  test.setTimeout(180_000)
  const app = await createApp(undefined, (dir) => {
    execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/e2e/big.ts', dir], { env: { ...process.env, VIRE_MODE: 'test' } })
  })
  try {
    expect(query<{ cards: number; logs: number }>(app.dir, 'SELECT (SELECT count(*) FROM cards) AS cards, (SELECT count(*) FROM review_logs) AS logs')).toEqual([expect.objectContaining({ cards: 10_000, logs: 100_000 })])
    await openReview(page, app.url)
    await page.evaluate(() => {
      const marks: Marks = { from: 0, what: 'reveal', reveal: [], grade: [] }
      Object.assign(window, { marks })
      const text = () => document.querySelector('#card-prompt')?.textContent
      let shown = text()
      addEventListener('keydown', (e) => {
        if (!['Enter', ' ', '3'].includes(e.key)) return
        marks.from = e.timeStamp
        marks.what = e.key === '3' ? 'grade' : 'reveal'
      }, true)
      new MutationObserver(() => {
        const { from, what } = marks
        if (!from || !(what === 'reveal' ? document.querySelector('#answer-text') : text() !== undefined && text() !== shown)) return
        marks.from = 0
        shown = text()
        // A message sent from the frame's own callback arrives after that frame has been drawn.
        requestAnimationFrame(() => {
          const { port1, port2 } = new MessageChannel()
          port1.onmessage = () => marks[what].push(performance.now() - from)
          port2.postMessage(0)
        })
      }).observe(document.body, { childList: true, subtree: true, characterData: true })
    })
    const read = () => page.evaluate(() => (window as unknown as { marks: Marks }).marks)
    const has = (what: 'reveal' | 'grade', n: number) => page.waitForFunction(([w, count]) => (window as unknown as { marks: Marks }).marks[w].length === count, [what, n] as const)
    for (let i = 1; i <= SAMPLES; i++) {
      if (await field(page).count()) {
        await page.keyboard.type('pöydällä')
        await page.keyboard.press('Enter')
      } else await page.keyboard.press('Space')
      await has('reveal', i)
      await page.keyboard.press('3')
      await has('grade', i)
    }
    await expect.poll(() => logs(app.dir).length).toBe(100_000 + SAMPLES)
    const { reveal, grade } = await read()
    const p95 = (all: number[]) => [...all].sort((a, b) => a - b)[Math.ceil(all.length * 0.95) - 1] ?? Infinity
    test.info().annotations.push({ type: 'p95 in ms', description: `reveal ${p95(reveal).toFixed(1)}, grade ${p95(grade).toFixed(1)}` })
    expect(p95(reveal)).toBeLessThan(50)
    expect(p95(grade)).toBeLessThan(100)
  } finally {
    await app.remove()
  }
})
