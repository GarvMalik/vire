/** Restore and export against a real database in a temporary folder (REQ-014, REQ-020). */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupsDir } from '~/db/backup.server'
import { connect } from '~/db/migrate.server'
import type { BackupView } from '~/lib/shared/transfer'
import { closeDb, useDatabase, withDb, withDbAlone } from '~/server/db.server'
import { serveExport } from '~/server/export.server'
import { serveImportHelp } from '~/server/import-help.server'
import * as profiles from '~/server/profiles-handlers.server'
import * as study from '~/server/study-handlers.server'
import * as transfer from '~/server/transfer-handlers.server'
import { ok } from '~/lib/shared/result'
import { unwrap } from '../srs/helpers'

const KEY = 'sk-dummy-0123456789-KEY'
let dir: string
let logged: string[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-transfer-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
  vi.stubEnv('VIRE_CONTENT_DIR', join(dir, 'no-content'))
  for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY', 'AZURE_SPEECH_KEY', 'ELEVENLABS_API_KEY']) vi.stubEnv(name, KEY)
  logged = []
  for (const level of ['log', 'error', 'warn'] as const) vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.join(' ')))
})
afterEach(async () => {
  await closeDb()
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const reviews = () => withDb(async (db) => ok((await db.client.execute('SELECT count(*) AS n FROM review_logs')).rows[0]?.n))

async function gradeOne(): Promise<void> {
  const view = unwrap(await study.startSession())
  const card = view.current!
  unwrap(await study.gradeCard({ data: { sessionId: view.sessionId, attemptId: crypto.randomUUID(), cardId: card.id, version: card.version, grade: 3, durationMs: 1000, answerText: null } }))
}

/** A copy taken after one review, with one more review made since. */
async function copyThenReview(): Promise<BackupView> {
  await gradeOne()
  const copy = unwrap(await transfer.makeBackup()).find((b) => b.name.includes('manual'))!
  await gradeOne()
  return copy
}

describe('REQ-014 export in a recovery preview', () => {
  it('REQ-014 the file holds what the preview shows, not the live data', async () => {
    const exported = async () => ((await (await serveExport('json')).json()) as { tables: { reviewLogs?: unknown[]; review_logs?: unknown[] } }).tables
    await gradeOne()
    const shot = unwrap(await profiles.createSnapshot({ data: { class: 'manual', label: null } }))
    await gradeOne()
    const count = async () => Object.entries(await exported()).find(([name]) => /^review_?logs$/i.test(name))?.[1]?.length
    expect(await count()).toBe(2)
    unwrap(await profiles.enterRecovery({ data: { snapshotId: shot.id } }))
    expect(await count()).toBe(1)
    unwrap(await profiles.exitRecovery())
    expect(await count()).toBe(2)
  })

  it('REQ-014 every download link in the app leads to an export that exists', async () => {
    const files = readdirSync('src/components', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
    const links = files.flatMap((f) => [...readFileSync(join('src/components', f), 'utf8').matchAll(/href="([^"]*export[^"]*)"/g)].map((m) => m[1]!))
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link).toMatch(/^\/export\/\w+$/)
      const answer = await serveExport(link.slice('/export/'.length))
      expect(answer.status, link).toBe(200)
      await answer.text()
    }
  })
})

describe('REQ-020 restore', () => {
  it('REQ-020 restores, keeps a copy of what was there, and the app goes on without a restart', async () => {
    const copy = await copyThenReview()
    expect(unwrap(await transfer.previewRestore({ data: { name: copy.name } }))).toEqual({ newer: 1 })
    const before = unwrap(await transfer.listBackups()).map((b) => b.name)

    expect(await transfer.restoreBackup({ data: { name: copy.name, newer: 1 } })).toEqual(ok(null))
    expect(unwrap(await reviews())).toBe(1)
    const saved = unwrap(await transfer.listBackups()).find((b) => !before.includes(b.name) && b.name.includes('restore'))
    expect(saved?.reviews).toBe(2)
    await gradeOne()
    expect(unwrap(await reviews())).toBe(2)
  })

  it('REQ-020 after a clean reset, brings back the reviews of the copy', async () => {
    const copy = await copyThenReview()
    unwrap(await profiles.cleanSeedReset({ data: { confirmText: 'RESET' } }))
    expect(unwrap(await reviews())).toBe(0)
    expect(await transfer.restoreBackup({ data: { name: copy.name, newer: 0 } })).toEqual(ok(null))
    expect(unwrap(await reviews())).toBe(1)
  })

  it('REQ-020 a blank profile sees only its own copies, and stays blank after a restore', async () => {
    const copy = await copyThenReview()
    const blank = unwrap(await profiles.createProfile({ data: { name: 'Work', seeded: false } }))
    unwrap(await profiles.switchProfile({ data: { profileId: blank.id } }))
    expect(unwrap(await transfer.listBackups()).map((b) => b.name)).not.toContain(copy.name)
    const own = unwrap(await transfer.makeBackup()).find((b) => b.name.includes('manual'))!
    vi.stubEnv('VIRE_CONTENT_DIR', join(process.cwd(), 'src/content'))
    expect(await transfer.restoreBackup({ data: { name: own.name, newer: 0 } })).toEqual(ok(null))
    expect(unwrap(await withDb(async (db) => ok((await db.client.execute('SELECT count(*) AS n FROM notes')).rows[0]?.n)))).toBe(0)
  })

  it('REQ-020 switching to a profile whose database is missing goes back to the one in use', async () => {
    await gradeOne()
    const blank = unwrap(await profiles.createProfile({ data: { name: 'Work', seeded: false } }))
    rmSync(join(dir, blank.dbPath))
    const answer = await profiles.switchProfile({ data: { profileId: blank.id } })
    expect(answer).toMatchObject({ ok: false })
    expect(answer.ok ? '' : answer.error.message).toMatch(/will not start empty.*--profile=work.*still in Default/s)
    expect(unwrap(await profiles.listProfiles()).activeProfileId).toBe('default')
    expect(unwrap(await reviews())).toBe(1)
  })

  it('REQ-020 refuses if the number of newer reviews has changed, and changes nothing', async () => {
    const copy = await copyThenReview()
    await gradeOne()
    expect(await transfer.restoreBackup({ data: { name: copy.name, newer: 1 } })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(unwrap(await reviews())).toBe(3)
  })

  it('REQ-020 takes only a listed name, never a path', async () => {
    const copy = await copyThenReview()
    for (const name of [join(backupsDir(dir), copy.name), `../backups/${copy.name}`, 'nothing.db']) {
      expect(await transfer.restoreBackup({ data: { name, newer: 1 } })).toMatchObject({ ok: false, error: { code: 'not_found' } })
      expect(await transfer.previewRestore({ data: { name } })).toMatchObject({ ok: false, error: { code: 'not_found' } })
    }
  })

  it('REQ-020 a copy that fails after the files have moved leaves the old database in use', async () => {
    const copy = await copyThenReview()
    // Listed and readable, but without a guard of the review history, so it is refused after the swap.
    const spoilt = connect(join(backupsDir(dir), copy.name))
    const trigger = (await spoilt.execute("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'review_logs' LIMIT 1")).rows[0]?.name
    await spoilt.execute(`DROP TRIGGER ${typeof trigger === 'string' ? trigger : ''}`)
    spoilt.close()
    expect(await transfer.restoreBackup({ data: { name: copy.name, newer: 1 } })).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(unwrap(await reviews())).toBe(2)
    await gradeOne()
    expect(unwrap(await reviews())).toBe(3)
  })

  it('REQ-020 other requests wait until the restore is done, and a second restore is refused', async () => {
    const order: string[] = []
    let finish = () => {}
    const restoring = withDbAlone(async () => {
      await new Promise<void>((resolve) => (finish = resolve))
      order.push('restore')
      return ok(null)
    })
    const read = withDb(() => Promise.resolve(ok(order.push('read'))))
    expect(await withDbAlone(() => Promise.resolve(ok(null)))).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    await vi.waitFor(() => expect(finish.toString()).not.toBe('() => {}'))
    finish()
    await Promise.all([restoring, read])
    expect(order).toEqual(['restore', 'read'])
  })

  it('REQ-020 waits for work in hand, and gives up politely if it does not end', async () => {
    const release = await useDatabase()
    let ran = false
    const work = () => Promise.resolve(ok((ran = true)))
    expect(await withDbAlone(work, 10)).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect(ran).toBe(false)
    const second = withDbAlone(work)
    release()
    expect(await second).toEqual(ok(true))
  })
})

describe('REQ-014 export downloads', () => {
  it.each([
    ['json', 'json'],
    ['markdown', 'md'],
    ['csv', 'csv'],
    ['anki', 'txt'],
  ])('REQ-014 %s is a streamed attachment, named by date, not to be stored, without keys', async (format, extension) => {
    await gradeOne()
    const response = await serveExport(format, new Date(2026, 11, 23, 12).getTime())
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="vire-2026-12-23.${extension}"`)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const text = await response.text()
    expect(text.length).toBeGreaterThan(50)
    expect(text).not.toContain(KEY)
    expect(logged.join('\n')).not.toContain(KEY)
    // The download has let go of the database.
    expect(await withDbAlone(() => Promise.resolve(ok(null)), 10)).toEqual(ok(null))
  })

  it('REQ-014 a download that is abandoned lets go too, and an unknown format is not found', async () => {
    const response = await serveExport('json')
    await response.body?.cancel()
    expect(await withDbAlone(() => Promise.resolve(ok(null)), 10)).toEqual(ok(null))
    expect((await serveExport('../vire.db')).status).toBe(404)
  })
})

describe('REQ-014 files that help to make an import', () => {
  const look = async (name: string, text: string, track: 'fi' | 'en' = 'fi') => unwrap(await transfer.previewImport({ data: { name, text, columns: null, track } }))
  const keepBom = async (name: string) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(await serveImportHelp(name).arrayBuffer())

  it('REQ-014 the template adds nothing as it is, and what is written into it', async () => {
    const reply = serveImportHelp('template')
    expect(reply.headers.get('content-disposition')).toBe('attachment; filename="vire-words.csv"')
    const template = await keepBom('template')
    expect(template.startsWith('\uFEFFword,meaning,')).toBe(true)
    expect(await look('vire-words.csv', template)).toMatchObject({ kind: 'csv', add: { notes: 0 }, problems: [], chosen: { front: 0, back: 1, header: true } })
    expect(await look('vire-words.csv', `${template}talo,house,A1,,,,\r\n,,,,,,\r\n`)).toMatchObject({ add: { notes: 1 }, problems: [], sample: [{ front: 'talo', back: 'house' }] })
    // The examples are right as well, once they are no longer marked as examples.
    const used = await look('vire-words.csv', template.replace(/^# (?!Examples)/gm, ''))
    expect(used).toMatchObject({ add: { notes: 2 }, problems: [] })
    expect(used.extras).toHaveLength(5)
  })

  it('REQ-014 the example in the instructions for an AI is a file Vire takes whole', async () => {
    const reply = serveImportHelp('instructions')
    expect(reply.headers.get('content-disposition')).toBe('attachment; filename="vire-instructions-for-ai.md"')
    const text = await reply.text()
    const blocks = [...text.matchAll(/```csv\n([\s\S]*?)\n```/g)].map((m) => m[1]!)
    expect(blocks).toHaveLength(2)
    expect(blocks[1]!.startsWith(`${blocks[0]!}\n`)).toBe(true)
    expect(await look('made.csv', blocks[1]!)).toMatchObject({ add: { notes: 1 }, problems: [], sample: [{ front: 'viitsiä' }] })
  })

  it('REQ-014 any other name is not found', () => {
    for (const name of ['../vire.db', 'constructor', '']) expect(serveImportHelp(name).status).toBe(404)
  })
})
