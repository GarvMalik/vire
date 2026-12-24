/** Shared by the end-to-end tests. Each test that needs one gets its own server and its own data folder. */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test as base, expect, type Page, type Request } from '@playwright/test'
import type { Chapter, ConfusionSets, ContentNote, Manifest, Pack } from '../../src/lib/shared/content'

export { expect }

export type App = {
  url: string
  dir: string
  start(): Promise<void>
  stop(signal: 'SIGTERM' | 'SIGKILL'): Promise<void>
  /** Stops the server and starts it again with its clock `ms` further on. */
  later(ms: number): Promise<void>
  /** The time the server has now. */
  now(): number
}

export const DAY = 86_400_000

/** A port nobody has, so that suites can run beside each other. */
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))))
    })
  })

/** Empty, so that a key in the shell can never reach a paid service from a test. */
const NO_KEYS = Object.fromEntries(
  ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'AZURE_SPEECH_KEY', 'ELEVENLABS_API_KEY'].map((name) => [name, '']),
)

/** `env`: for a fake provider on this machine, or a server that is cut off from the network. `imports`: modules loaded before the app. */
export async function createApp(content?: string, fill?: (dir: string) => void, { env = {}, imports = [] }: { env?: Record<string, string>; imports?: string[] } = {}): Promise<App & { remove(): Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), 'vire-e2e-own-'))
  fill?.(dir)
  const port = await freePort()
  const url = `http://127.0.0.1:${port}`
  let ahead = 0
  let stop: ((signal: 'SIGTERM' | 'SIGKILL') => Promise<void>) | null = null
  const app = {
    url,
    dir,
    async start() {
      const child = spawn(process.execPath, ['./tests/e2e/clock.ts', ...imports].flatMap((file) => ['--import', file]).concat('.output/server/index.mjs'), {
        env: {
          ...process.env,
          ...NO_KEYS,
          VIRE_MODE: 'test',
          VIRE_DATA_DIR: dir,
          VIRE_CONTENT_DIR: content ?? join(dir, 'no-content'),
          VIRE_E2E_AHEAD_MS: String(ahead),
          HOST: '127.0.0.1',
          PORT: String(port),
          ...env,
        },
        stdio: 'ignore',
      })
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      stop = async (signal) => {
        child.kill(signal)
        await exited
      }
      await expect.poll(() => fetch(`${url}/health`).then((r) => r.ok || r.status === 401, () => false), { intervals: [50], timeout: 10_000 }).toBe(true)
    },
    async stop(signal: 'SIGTERM' | 'SIGKILL') {
      await stop?.(signal)
      stop = null
    },
    async later(ms: number) {
      await app.stop('SIGTERM')
      ahead += ms
      await app.start()
    },
    now: () => Date.now() + ahead,
    async remove() {
      await app.stop('SIGTERM')
      rmSync(dir, { recursive: true, force: true })
    },
  }
  try {
    await app.start()
  } catch (error) {
    await app.remove()
    throw error
  }
  return app
}

type Own = { app: App; course: App; lived: App; part: (choice: Part) => Promise<App> }

export const test = base.extend<Own, { shared: App }>({
  /** One server for the tests that change nothing. */
  shared: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const app = await createApp()
      expect((await fetch(`${app.url}/export/csv`)).ok).toBe(true)
      const db = new DatabaseSync(join(app.dir, 'vire.db'))
      try {
        db.prepare('UPDATE notes SET introduced_at = COALESCE(introduced_at, ?)').run(app.now())
      } finally {
        db.close()
      }
      await use(app)
      await app.remove()
    },
    { scope: 'worker' },
  ],
  // eslint-disable-next-line no-empty-pattern
  app: async ({}, use) => {
    const app = await createApp()
    expect((await fetch(`${app.url}/export/csv`)).ok).toBe(true)
    const db = new DatabaseSync(join(app.dir, 'vire.db'))
    try {
      db.prepare('UPDATE notes SET introduced_at = COALESCE(introduced_at, ?)').run(app.now())
    } finally {
      db.close()
    }
    await use(app)
    await app.remove()
  },
  /** The same, with the supplied course in it. */
  // eslint-disable-next-line no-empty-pattern
  course: async ({}, use) => {
    const app = await createApp(join(process.cwd(), 'src/content'))
    // The first thing that is asked of the database loads the whole course. That is not what a test measures.
    expect((await fetch(`${app.url}/export/csv`)).ok).toBe(true)
    await use(app)
    await app.remove()
  },
  /** Three chapters and some English after four weeks of study: enough for every figure, a drill, and some cards that keep slipping. */
  // eslint-disable-next-line no-empty-pattern
  lived: async ({}, use) => {
    const english = { find: (n: ContentNote) => n.key.startsWith('en.') }
    const content = partOfCourse({ chapters: ['fi.object.partitive-verbs', 'fi.object.aspect', 'fi.sounds.length'], items: Array.from({ length: 12 }, () => english) })
    const started = ['Verbs that take the partitive', 'What the object’s case says about the action', 'Vowel and consonant length', PICKED, `${PICKED}, English`]
    const app = await createApp(content, (dir) => {
      execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'tests/e2e/lived.ts', dir, content, '28', ...started], { env: { ...process.env, VIRE_MODE: 'test' } })
    })
    await use(app)
    await app.remove()
    rmSync(content, { recursive: true, force: true })
  },
  /** The same, with a few of its chapters and packs. */
  // eslint-disable-next-line no-empty-pattern
  part: async ({}, use) => {
    const made: (() => Promise<void>)[] = []
    await use(async (choice) => {
      const content = partOfCourse(choice)
      const app = await createApp(content)
      // The first thing that is asked of the database opens it, and that loads the content.
      expect((await fetch(`${app.url}/export/csv`)).ok).toBe(true)
      made.push(async () => {
        await app.remove()
        rmSync(content, { recursive: true, force: true })
      })
      return app
    })
    for (const remove of made) await remove()
  },
})

export type Card = ContentNote['cards'][number]
export type Part = {
  /** Whole chapters, by key. */
  chapters?: string[]
  /** Single items, found anywhere in the course and put into a pack for each language, in this order. `cards` keeps some of their cards. */
  items?: { find: (note: ContentNote) => boolean; cards?: (card: Card) => boolean }[]
}
export const PICKED = 'Picked for the test'

/** A content folder that holds some of the real course, loaded the way the real one is. */
export function partOfCourse({ chapters = [], items = [] }: Part): string {
  const from = join(process.cwd(), 'src/content')
  const to = mkdtempSync(join(tmpdir(), 'vire-e2e-content-'))
  const read = <T>(file: string) => JSON.parse(readFileSync(join(from, file), 'utf8')) as T
  const all = <T>(kind: string) =>
    readdirSync(join(from, kind), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => read<T>(join(kind, f)))
  const every = all<Chapter>('chapters')
  // In the order of the manifest, so that a new pack at its end does not change what the tests are given.
  const order = read<Manifest>('manifest.json').packs.map((p) => p.key)
  const packs = all<Pack>('packs').sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
  const kept = every.filter((c) => chapters.includes(c.key))
  if (kept.length !== chapters.length) throw new Error(`Not all of ${chapters.join(', ')} are in the course.`)

  // The content format wants a pack, so there is always one, with an item that no kept chapter has.
  const spare = [...packs.flatMap((p) => p.notes), ...every.filter((c) => !kept.includes(c)).flatMap((c) => c.notes)]
  const picked = (items.length > 0 ? items : [{ find: () => true }]).map(({ find, cards }) => {
    const note = spare.find(find)
    if (!note) throw new Error('An item that the test asks for is not in the course.')
    spare.splice(spare.indexOf(note), 1)
    return cards ? { ...note, cards: note.cards.filter(cards) } : note
  })
  // An item has the language of its pack.
  const made = (['fi', 'en'] as const)
    .map((track) => ({ ...packs[0], track, key: `${track}.picked`, title: track === 'fi' ? PICKED : `${PICKED}, English`, notes: picked.filter((n) => n.key.startsWith('en.') === (track === 'en')) }))
    .filter((pack) => pack.notes.length > 0)
  const listed = read<Manifest>('manifest.json').chapters
  const manifest: Manifest = {
    // The format wants a chapter too. One that is named here and has no file is one that is still to come.
    chapters: chapters.length > 0 ? listed.filter((c) => chapters.includes(c.key)) : listed.slice(0, 1),
    packs: made.map(({ key, track, title, notes }) => ({ key, track, title, items: notes.length })),
  }
  const sets = read<ConfusionSets>('confusion.json')
    .map((s) => ({ ...s, members: s.members.filter((m) => chapters.includes(m)) }))
    .filter((s) => s.members.length > 1)
  const write = (file: string, value: unknown) => writeFileSync(join(to, file), JSON.stringify(value))
  mkdirSync(join(to, 'chapters'))
  mkdirSync(join(to, 'packs'))
  write('manifest.json', manifest)
  write('confusion.json', sets)
  made.forEach((pack) => write(`packs/${pack.track}.json`, pack))
  kept.forEach((chapter, i) => write(`chapters/${i}.json`, chapter))
  return to
}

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

/** Keys pressed in the first milliseconds after a page has loaded, before React has taken it over, go nowhere. */
export async function gotoReady(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator('html')).toHaveAttribute('data-single-keys', /on|off/)
}

/** Everything the scheduler keeps on a card, so that two moments can be compared exactly. */
export const schedule = (dir: string) =>
  query<Record<string, unknown>>(
    dir,
    `SELECT id, state, schedule_status, stability, stability_fast, difficulty, due_at, last_review_at, reps, lapses,
            scheduled_days, learning_step, misses, leech_at, success_days, first_rating FROM cards ORDER BY id`,
  )

export const isGrade = (r: Request) => (r.postData() ?? '').includes('durationMs')
export const isUndo = (r: Request) => {
  const body = r.postData() ?? ''
  return body.includes('attemptId') && body.includes('sessionId') && !body.includes('replacementId') && !isGrade(r)
}

export const prompt = (page: Page) => page.locator('#card-prompt')
export const field = (page: Page) => page.getByRole('textbox', { name: /^Your (answer|version)$/ })
export const choices = (page: Page) => page.getByRole('list', { name: 'Choices' })
export const answer = (page: Page) => page.getByRole('region', { name: /^Answer/ })
export const grades = (page: Page) => page.getByRole('group', { name: 'How well did you remember it?' })
export const drawer = (page: Page) => page.getByRole('dialog', { name: 'Go over it' })
/** There only once the last grade is saved. */
export const undoButton = (page: Page) => page.getByRole('button', { name: /^Undo/ })
export const finished = (page: Page) => page.getByText('Nothing left to review now.')

export const teachCard = (page: Page) => page.locator('#teach-card')

export async function clearTeach(page: Page) {
  await expect(prompt(page).or(teachCard(page)).or(finished(page))).toBeVisible()
  while (await teachCard(page).isVisible()) {
    const done = page.waitForResponse((r) => r.request().method() === 'POST')
    await page.getByRole('button', { name: /Got it, test me next/ }).click()
    await done
    await expect(prompt(page).or(teachCard(page)).or(finished(page))).toBeVisible()
  }
}

export async function openReview(page: Page, url: string) {
  await page.goto(`${url}/review`)
  await clearTeach(page)
}

/** Shows the answer from the keyboard, without answering first, so that nothing is graded. */
export async function reveal(page: Page) {
  await expect(prompt(page)).toBeVisible()
  if (await field(page).count()) await page.getByRole('button', { name: 'Show answer' }).press('Enter')
  else await page.keyboard.press('Space')
  await expect(grades(page)).toBeVisible()
}

/** Types an answer and sends it. A wrong one saves Again and opens the drawer (D15), so this does not wait for the grade row. */
export async function answerWith(page: Page, text: string) {
  await expect(field(page)).toBeFocused()
  await field(page).fill(text)
  await page.keyboard.press('Enter')
}

/** The drawer hears digits only some time after it opens, so a digit is pressed until it has done its work. */
export async function pressUntil(page: Page, key: string, done: () => Promise<void>) {
  await expect(async () => {
    await page.keyboard.press(key)
    await done()
  }).toPass({ intervals: [50] })
}

export const drawerField = (page: Page) => drawer(page).getByRole('textbox', { name: /^(Type it again|Write the answer)$/ })

export async function skip(page: Page) {
  await drawer(page).getByRole('button', { name: 'Skip this step', exact: true }).press('Enter')
  await expect(drawer(page)).toHaveCount(0)
}

/** Again opens the drawer once it is saved. The step is then skipped, which is recorded (REQ-007). */
export async function gradeSaved(page: Page, key: '1' | '2' | '3' | '4') {
  await page.keyboard.press(key)
  if (key === '1') {
    await skip(page)
  }
  await expect(undoButton(page)).toBeVisible()
}

/** Starts these chapters and packs (marking their notes introduced so quiz-only tests go straight to prompts). */
export function start(app: App, ...titles: string[]) {
  const db = new DatabaseSync(join(app.dir, 'vire.db'))
  try {
    const set = 'UPDATE collections SET started_at = ?'
    if (titles.length === 0) {
      db.prepare(set).run(app.now())
      db.prepare('UPDATE notes SET introduced_at = COALESCE(introduced_at, ?)').run(app.now())
    }
    for (const title of titles) {
      if (Number(db.prepare(`${set} WHERE title LIKE ? || '%'`).run(app.now(), title).changes) === 0) throw new Error(`No chapter or pack is called ${title}.`)
      db.prepare(
        `UPDATE notes SET introduced_at = COALESCE(introduced_at, ?)
         WHERE id IN (SELECT cn.note_id FROM collection_notes cn JOIN collections c ON c.id = cn.collection_id WHERE c.title LIKE ? || '%')`,
      ).run(app.now(), title)
    }
  } finally {
    db.close()
  }
}

/** Starts these chapters and packs leaving notes unintroduced (`introduced_at IS NULL`) to test Learn-Before-Test waves. */
export function startUnintroduced(app: App, ...titles: string[]) {
  const db = new DatabaseSync(join(app.dir, 'vire.db'))
  try {
    const set = 'UPDATE collections SET started_at = ?'
    if (titles.length === 0) db.prepare(set).run(app.now())
    for (const title of titles) if (Number(db.prepare(`${set} WHERE title LIKE ? || '%'`).run(app.now(), title).changes) === 0) throw new Error(`No chapter or pack is called ${title}.`)
  } finally {
    db.close()
  }
}

/**
 * Everything a reader or a screen reader could find: the text, the attributes that carry words, the title
 * and the accessibility tree. Whole words only, so that a short answer is not found inside another word.
 */
export async function findAnywhere(page: Page, words: readonly string[]): Promise<string[]> {
  const times = await countAnywhere(page, words)
  return words.filter((_, i) => times[i] !== 0)
}

/** How often each is there. */
export async function countAnywhere(page: Page, words: readonly string[]): Promise<number[]> {
  const parts = await page.evaluate(() => {
    const out = [document.title]
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) if (!walker.currentNode.parentElement?.closest('script, style')) out.push(walker.currentNode.nodeValue ?? '')
    const silent = new Set(['class', 'style', 'id', 'for', 'lang', 'd', 'viewBox', 'xmlns', 'href', 'src', 'nonce', 'aria-labelledby', 'aria-describedby'])
    for (const e of document.body.querySelectorAll('*:not(script, style)')) {
      for (const a of e.attributes) if (!silent.has(a.name)) out.push(a.value)
      if (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) out.push(e.value)
    }
    return out
  })
  const all = [...parts, await page.locator('body').ariaSnapshot()].join('\n').normalize('NFC').toLowerCase()
  const escape = (text: string) => text.normalize('NFC').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return words.map((word) => [...all.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'gu'))].length)
}

export type Asked = { id: string; mode: Card['mode']; text: string; options: string[] | null; display: string; accept: string[]; chapter: string; note: string }
/** The card that is on screen, from the database. */
export async function asked(page: Page, app: App): Promise<Asked> {
  const shown = (await prompt(page).innerText()).replace(/\s+/g, ' ')
  const rows = query<{ id: string; mode: Card['mode']; prompt: string; answer: string; chapter: string; note: string }>(
    app.dir,
    `SELECT c.id, c.mode, c.prompt, c.answer, c.note_id AS note, (SELECT o.title FROM collection_notes n JOIN collections o ON o.id = n.collection_id WHERE n.note_id = c.note_id ORDER BY o.position LIMIT 1) AS chapter
     FROM cards c WHERE c.deleted_at IS NULL AND c.suspended_at IS NULL`,
  )
  const found = rows.flatMap((row) => {
    const p = JSON.parse(row.prompt) as Card['prompt']
    const a = JSON.parse(row.answer) as Card['answer']
    const parts = [p.instruction, ...p.text.split('___'), p.gloss ?? '', p.cue ?? ''].map((t) => t.replaceAll('*', '').replace(/\s+/g, ' ').trim())
    return parts.every((part) => shown.includes(part)) ? [{ id: row.id, mode: row.mode, text: p.text, options: p.options ?? null, display: a.display, accept: a.accept, chapter: row.chapter, note: row.note }] : []
  })
  // The longest text wins where one prompt contains another.
  const best = found.sort((a, b) => b.text.length - a.text.length)[0]
  if (!best) throw new Error(`No card asks: ${shown}`)
  return best
}
