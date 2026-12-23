import { afterEach, describe, expect, it, vi } from 'vitest'
import * as handlers from '~/server/capture-handlers.server'

afterEach(() => vi.restoreAllMocks())

describe('REQ-019 capture server functions', () => {
  it.each([
    ['recognise', { text: '   ', kind: null, id: null }],
    ['recognise', { text: 'a'.repeat(5001), kind: null, id: null }],
    ['recognise', { text: 'ovi', kind: 'poem', id: null }],
    ['enrich', { id: '../x' }],
    ['accept', { id: '0198d3f0-0000-7000-8000-000000000000', collectionId: null, notes: [{ lemma: 'ovi', cards: [] }] }],
    ['discard', null],
  ] as const)('REQ-019 %s refuses bad input', async (name, data) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await handlers[name]({ data })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(JSON.stringify(logged.mock.calls)).not.toContain('ovi')
  })
})
