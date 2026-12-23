/** The wrappers of the Phase 4 server functions: input is validated and passed on. The services have their own tests in tests/srs. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as leeches from '~/db/leech-service.server'
import * as libraryService from '~/db/library-service.server'
import * as memoryService from '~/db/memory-service.server'
import * as studyService from '~/db/study-service.server'
import * as transferService from '~/db/transfer-service.server'
import { ok } from '~/lib/shared/result'
import { closeDb } from '~/server/db.server'
import * as library from '~/server/library-handlers.server'
import * as memory from '~/server/memory-handlers.server'
import * as study from '~/server/study-handlers.server'
import * as transfer from '~/server/transfer-handlers.server'

const mocked = vi.hoisted(() => (names: string[]) => Object.fromEntries(names.map((name) => [name, vi.fn(() => Promise.resolve({ ok: true, data: 'from the service' }))])))
vi.mock('~/db/leech-service.server', () => mocked(['listLeeches', 'listSuspended', 'reformulate', 'setSuspended']))
vi.mock('~/db/library-service.server', () => mocked(['createCollection', 'updateCollection', 'setMembership', 'listConfusionSets', 'saveConfusionSet']))
vi.mock('~/db/memory-service.server', () => mocked(['getMemoryStats', 'simulateLoad', 'moveDueDates', 'getOptimiser', 'fitWeights', 'acceptFit', 'useWeights']))
vi.mock('~/db/study-service.server', () => mocked(['startContrast', 'swapCard', 'chooseCause', 'finishRemediation']))
vi.mock('~/db/transfer-service.server', () => mocked(['exportAs', 'previewImport', 'runImport', 'listBackups', 'makeBackup', 'previewRestore', 'backupNamed']))

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-phase4-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
  vi.stubEnv('VIRE_CONTENT_DIR', join(dir, 'no-content'))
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
const file = { name: 'a.csv', text: 'ovi,door', columns: null, track: 'fi' }
type Run = (args?: { data: unknown }) => Promise<unknown>
type Service = Record<string, unknown>

const PLAIN: [string, string, Service, object][] = [
  ['REQ-012', 'listConfusionSets', libraryService, library],
  ['REQ-003', 'getMemoryStats', memoryService, memory],
  ['REQ-003', 'moveDueDates', memoryService, memory],
  ['REQ-013', 'getOptimiser', memoryService, memory],
  ['REQ-013', 'fitWeights', memoryService, memory],
  ['REQ-008', 'listLeeches', leeches, memory],
  ['REQ-008', 'listSuspended', leeches, memory],
  ['REQ-020', 'listBackups', transferService, transfer],
  ['REQ-020', 'makeBackup', transferService, transfer],
]

const card = { mode: 'typed', prompt: { lang: 'fi', instruction: 'Answer', text: '___', cue: null }, answer: { lang: 'fi', display: 'ovi', accept: ['ovi'], reject: [], lemma: null, features: null, form: null, note: null, examples: [] } }

// [REQ, name, service, handlers, good input, bad input]
const INPUT: [string, string, Service, object, object, object][] = [
  ['REQ-005', 'startContrast', studyService, study, { setId: id }, { setId: 'x' }],
  ['REQ-005', 'swapCard', studyService, study, { sessionId: id, cardId: id }, { sessionId: id }],
  ['REQ-007', 'chooseCause', studyService, study, { sessionId: id, attemptId: id, cause: 'slip', replacementId: id }, { sessionId: id, attemptId: id, cause: 'luck', replacementId: id }],
  ['REQ-007', 'finishRemediation', studyService, study, { attemptId: id, retryText: 'ovea' }, { attemptId: id, retryText: '' }],
  ['REQ-012', 'createCollection', libraryService, library, { kind: 'deck', track: 'fi', title: 'Mine', cefr: null, text: null }, { kind: 'deck', track: 'fi', title: ' ', cefr: null, text: null }],
  ['REQ-012', 'updateCollection', libraryService, library, { id, title: 'Mine', cefr: null, text: null }, { id, title: 'Mine' }],
  ['REQ-012', 'setMembership', libraryService, library, { noteId: id, collectionId: id, member: true }, { noteId: id, collectionId: id }],
  ['REQ-012', 'saveConfusionSet', libraryService, library, { id: null, title: 'Two', members: [id, id] }, { id: null, title: 'One', members: [id] }],
  ['REQ-003', 'simulateLoad', memoryService, memory, { desiredRetention: 0.9 }, { desiredRetention: 0.99 }],
  ['REQ-013', 'acceptFit', memoryService, memory, { fitId: id, moveDueDates: false }, { fitId: id }],
  ['REQ-013', 'useWeights', memoryService, memory, { id: null, moveDueDates: true }, { id: 'default', moveDueDates: true }],
  ['REQ-008', 'reformulate', leeches, memory, { cardId: id, version: 0, change: { kind: 'suspend' } }, { cardId: id, version: 0, change: { kind: 'split', cards: [card] } }],
  ['REQ-008', 'setSuspended', leeches, memory, { cardId: id, suspended: true }, { cardId: id, suspended: 'yes' }],
  ['REQ-014', 'previewImport', transferService, transfer, file, { ...file, text: '' }],
  ['REQ-014', 'runImport', transferService, transfer, { ...file, deck: 'Words', token: 't' }, { ...file, deck: 'Words' }],
  ['REQ-020', 'previewRestore', transferService, transfer, { name: 'start.db' }, { name: 'a'.repeat(201) }],
]

describe('Phase 4 server functions', () => {
  it.each(PLAIN)('%s %s calls the service', async (_, name, service, handlers) => {
    expect(await (handlers as Record<string, Run>)[name]?.()).toEqual(ok('from the service'))
    expect(vi.mocked(service[name] as Run)).toHaveBeenCalledWith(expect.objectContaining({ mode: 'test' }), null, expect.any(Number))
  })

  it.each(INPUT)('%s %s validates its input and passes it on', async (_, name, service, handlers, good, bad) => {
    const run = (handlers as Record<string, Run>)[name] as Run
    expect(await run({ data: bad })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(service[name]).not.toHaveBeenCalled()
    expect(await run({ data: good })).toEqual(ok('from the service'))
    const args = vi.mocked(service[name] as (...all: unknown[]) => unknown).mock.calls[0]
    expect(args?.slice(1, 3)).toEqual([expect.objectContaining(good), expect.any(Number)])
  })

  it('REQ-008 suggestReformulation validates its input, and needs a card on the leech list', async () => {
    expect(await memory.suggestReformulation({ data: { cardId: id, kind: 'suspend' } })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    vi.mocked(leeches.listLeeches).mockResolvedValue(ok([]))
    expect(await memory.suggestReformulation({ data: { cardId: id, kind: 'cue' } })).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })

  it('REQ-007 the corrected answer is checked like any answer', async () => {
    await study.finishRemediation({ data: { attemptId: id, retryText: 'ovia' } })
    const check = vi.mocked(studyService.finishRemediation).mock.calls[0]?.[3]
    const answer = { ...card.answer, lang: 'fi' as const, lemma: 'ovi', features: { SIJAMUOTO: 'osanto', NUMBER: 'singular' }, accept: ['ovea'] }
    expect(await check?.(answer, 'ovia')).toMatchObject({ verdict: 'mismatch', comparison: { kind: 'case', label: 'plural, not singular' } })
  })
})
