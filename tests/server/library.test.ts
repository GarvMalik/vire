/** The wrappers only: the service behind them has its own tests in tests/srs. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as service from '~/db/library-service.server'
import { ok } from '~/lib/shared/result'
import { closeDb } from '~/server/db.server'
import * as library from '~/server/library-handlers.server'

vi.mock('~/db/library-service.server', () => {
  const done = () => vi.fn(() => Promise.resolve({ ok: true, data: 'from the service' }))
  return {
    listCollections: done(),
    getChapter: done(),
    getPack: done(),
    startCollection: done(),
    listNotes: done(),
    getNote: done(),
    markDoubt: done(),
    listDoubtful: done(),
    chooseVersion: done(),
  }
})

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-library-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  await closeDb()
  rmSync(dir, { recursive: true, force: true })
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

const id = '01920000-0000-7000-8000-000000000000'
const passed = (input: unknown): unknown[] => [expect.objectContaining({ mode: 'test' }), input, expect.any(Number)]
const answer = ok('from the service')

describe('library server functions', () => {
  it.each([
    ['REQ-024 listCollections', 'listCollections'],
    ['REQ-022 listDoubtful', 'listDoubtful'],
  ] as const)('%s calls the service', async (_, name) => {
    expect(await library[name]()).toEqual(answer)
    expect(vi.mocked(service[name]).mock.calls).toEqual([passed(null)])
  })

  it.each([
    ['R7.1.5 getPack', 'getPack', { id }, { id: 'x' }],
    ['REQ-026 getChapter', 'getChapter', { id }, { id: 'x' }],
    ['REQ-024 startCollection', 'startCollection', { id, started: true }, { id }],
    ['REQ-012 listNotes', 'listNotes', { track: 'fi', collectionId: null, query: 'pöytä', offset: 0, level: null, progress: null, order: 'usual', reading: null, region: null, rudeness: null, tier: null }, { track: null, collectionId: null, query: '', offset: -1 }],
    ['REQ-022 getNote', 'getNote', { id }, {}],
    ['REQ-022 markDoubt', 'markDoubt', { id, note: null }, { id, note: 'a'.repeat(601) }],
    ['REQ-012 chooseVersion', 'chooseVersion', { id, keep: 'mine' }, { id, keep: 'both' }],
    ['REQ-027 listNotes', 'listNotes', { track: null, collectionId: null, query: '', offset: 0, level: 'B1', progress: 'settled', order: 'seen', reading: 'unread', region: null, rudeness: null, tier: null }, { track: null, collectionId: null, query: '', offset: 0, level: 'B3' }],
  ] as const)('%s validates its input and passes it on', async (_, name, good, bad) => {
    const run = library[name] as (args: { data: unknown }) => Promise<unknown>
    expect(await run({ data: bad })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(service[name]).not.toHaveBeenCalled()
    expect(await run({ data: good })).toEqual(answer)
    expect(vi.mocked(service[name]).mock.calls).toEqual([passed(good)])
  })
})
