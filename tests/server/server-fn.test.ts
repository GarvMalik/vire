import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { ok } from '~/lib/shared/result'
import { handle, handleNoInput } from '~/server/server-fn.server'

const Input = z.object({ text: z.string().max(10) })
const secret = 'sk-dummy-captured-text'
const logged = () => vi.spyOn(console, 'error').mockImplementation(() => {})

afterEach(() => vi.restoreAllMocks())

/** One line, with these fields and the place of the error, which is a file, line and column. */
function expectLogged(calls: unknown[][], fields: { fn: string; name: string; code: string }) {
  expect(calls).toHaveLength(1)
  const { at, ...rest } = JSON.parse(String(calls[0]?.[0])) as { at: string[] }
  expect(rest).toEqual(fields)
  for (const place of at) expect(place).toMatch(/^[\w.-]+:\d+:\d+$/)
}

describe('server function wrapper', () => {
  it('passes parsed input on and returns the result', async () => {
    const run = handle('echo', Input, ({ text }) => ok(text))
    await expect(run({ data: { text: 'moi', extra: 1 } })).resolves.toEqual({ ok: true, data: 'moi' })
  })
  it('turns bad input into a failure without running or logging it', async () => {
    const log = logged()
    const body = vi.fn(() => ok(null))
    const result = await handle('echo', Input, body)({ data: { text: secret } })
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(body).not.toHaveBeenCalled()
    expectLogged(log.mock.calls, { fn: 'echo', name: 'ZodError', code: 'invalid' })
  })
  it('REQ-019 logs only the function, error name and code', async () => {
    const log = logged()
    const failing = handleNoInput('save', () => {
      throw Object.assign(new TypeError(secret), { code: 'SQLITE_BUSY', input: secret })
    })
    const result = await failing()
    expect(result).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(JSON.stringify(result)).not.toContain(secret)
    expectLogged(log.mock.calls, { fn: 'save', name: 'TypeError', code: 'SQLITE_BUSY' })
  })
  it('does not trust the name or code of a thrown value', async () => {
    const log = logged()
    await handleNoInput('save', () => Promise.reject(Object.assign(new Error('x'), { name: secret, code: secret })))()
    await handleNoInput('save', () => {
      throw secret
    })()
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret)
  })
})
