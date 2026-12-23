import { describe, expect, it, vi } from 'vitest'
import { logNamesOnly, placeOf } from '~/server/quiet-log.server'

describe('REQ-019 log narrowing', () => {
  it('passes text and reduces everything else to a name and code', () => {
    const [error, warn] = [vi.fn(), vi.fn()]
    const target = { error, warn }
    logNamesOnly(target)
    const secret = 'captured text'
    target.error('[uncaughtException]', Object.assign(new SyntaxError(secret), { code: 'EPIPE', body: secret }))
    target.warn({ name: secret, code: secret }, secret.length, null)
    const [label, line] = error.mock.calls[0] as [string, string]
    expect(label).toBe('[uncaughtException]')
    expect(line).not.toContain(secret)
    expect(JSON.parse(line)).toMatchObject({ name: 'SyntaxError', code: 'EPIPE' })
    const unknown = '{"name":"unknown","code":"internal"}'
    expect(warn.mock.calls).toEqual([[unknown, unknown, unknown]])
  })
})

describe('REQ-019 the place of an error', () => {
  it('is a file, line and column, and never the message', () => {
    const error = new Error('salainen muistiinpano\nkaksi rivi\u00e4')
    expect(placeOf(error)[0]).toMatch(/^quiet-log\.test\.ts:\d+:\d+$/)
    expect(placeOf(error).join()).not.toMatch(/salainen|muistiinpano|kaksi/)
    expect(placeOf('text')).toEqual([])
  })
})
