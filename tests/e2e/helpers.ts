/** Shared by the end-to-end tests. Each test that needs one gets its own server and its own data folder. */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test as base, expect, type Page, type Request } from '@playwright/test'

export { expect }

const PORT = 4329

export type App = {
  url: string
  dir: string
  start(): Promise<void>
  stop(signal: 'SIGTERM' | 'SIGKILL'): Promise<void>
}

async function createApp(content?: string): Promise<App & { remove(): Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), 'vire-e2e-own-'))
  const url = `http://127.0.0.1:${PORT}`
  let stop: ((signal: 'SIGTERM' | 'SIGKILL') => Promise<void>) | null = null
  const app = {
    url,
    dir,
    async start() {
      const child = spawn(process.execPath, ['.output/server/index.mjs'], {
        env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: dir, VIRE_CONTENT_DIR: content ?? join(dir, 'no-content'), HOST: '127.0.0.1', PORT: String(PORT) },
        stdio: 'ignore',
      })
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      stop = async (signal) => {
        child.kill(signal)
        await exited
      }
      await expect.poll(() => fetch(`${url}/health`).then((r) => r.ok, () => false), { intervals: [50], timeout: 10_000 }).toBe(true)
    },
    async stop(signal: 'SIGTERM' | 'SIGKILL') {
      await stop?.(signal)
      stop = null
    },
    async remove() {
      await app.stop('SIGTERM')
      rmSync(dir, { recursive: true, force: true })
    },
  }
  await app.start()
  return app
}

export const test = base.extend<{ app: App; course: App }>({
  // eslint-disable-next-line no-empty-pattern
  app: async ({}, use) => {
    const app = await createApp()
    await use(app)
    await app.remove()
  },
  /** The same, with the supplied course in it. */
  // eslint-disable-next-line no-empty-pattern
  course: async ({}, use) => {
    const app = await createApp(join(process.cwd(), 'src/content'))
    await use(app)
    await app.remove()
  },
})

export function query<T>(dir: string, sql: string, file = 'vire.db'): T[] {
  const db = new DatabaseSync(join(dir, file), { readOnly: true })
  try {
    return db.prepare(sql).all() as T[]
  } finally {
    db.close()
  }
}

export type Log = { card: string; attempt: string; rating: number; undone: number }
export const logs = (dir: string) =>
  query<Log>(dir, 'SELECT card_id AS card, attempt_id AS attempt, rating, rolled_back_at IS NOT NULL AS undone FROM review_logs ORDER BY reviewed_at, id')

/** Everything the scheduler keeps on a card, so that two moments can be compared exactly. */
export const schedule = (dir: string) =>
  query<Record<string, unknown>>(
    dir,
    `SELECT id, state, schedule_status, stability, stability_fast, difficulty, due_at, last_review_at, reps, lapses,
            scheduled_days, learning_step, misses, leech_at, success_days, first_rating FROM cards ORDER BY id`,
  )

export const isGrade = (r: Request) => (r.postData() ?? '').includes('durationMs')
export const isUndo = (r: Request) => (r.postData() ?? '').includes('attemptId') && !isGrade(r)

export const prompt = (page: Page) => page.locator('#card-prompt')
export const field = (page: Page) => page.getByRole('textbox', { name: 'Your answer' })
export const grades = (page: Page) => page.getByRole('group', { name: 'How well did you remember it?' })
/** There only once the last grade is saved. */
export const undoButton = (page: Page) => page.getByRole('button', { name: /^Undo/ })
export const finished = (page: Page) => page.getByText('Nothing left to review now.')

export async function openReview(page: Page, url: string) {
  await page.goto(`${url}/review`)
  await expect(prompt(page).or(finished(page))).toBeVisible()
}

/** Shows the answer from the keyboard. A typed card takes `text`, or a wrong answer. */
export async function reveal(page: Page, text = 'zzz') {
  await expect(prompt(page)).toBeVisible()
  if (await field(page).count()) {
    await field(page).fill(text)
    await page.keyboard.press('Enter')
  } else {
    await page.keyboard.press('Space')
  }
  await expect(grades(page)).toBeVisible()
}

export async function gradeSaved(page: Page, key: '1' | '2' | '3' | '4') {
  await page.keyboard.press(key)
  await expect(undoButton(page)).toBeVisible()
}
