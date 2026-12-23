import { afterEach, describe, expect, it } from 'vitest'
import { call } from '~/components/call'
import { onSignInAsked, settleSignIn } from '~/components/sign-in'
import { NOT_SIGNED_IN } from '~/lib/shared/access'
import { ok } from '~/lib/shared/result'

let stop = () => {}
afterEach(() => stop())
const shown = (answer?: boolean) => {
  let times = 0
  stop = onSignInAsked((open) => {
    if (!open) return
    times++
    if (answer !== undefined) queueMicrotask(() => settleSignIn(answer))
  })
  return () => times
}
/** Fails once with the given words, then works. */
const failing = (words: string) => {
  let sent = 0
  return { request: () => (++sent === 1 ? Promise.reject(new Error(words)) : Promise.resolve(ok(sent))), sent: () => sent }
}

describe('REQ-028 a request that fails', () => {
  it('REQ-028 is sent again after signing in, when the gate had refused it', async () => {
    const asked = shown(true)
    const { request } = failing(NOT_SIGNED_IN)
    expect(await call(request)).toEqual(ok(2))
    expect(asked()).toBe(1)
  })

  it('REQ-028 is not sent again when it may have been done, also if the session has ended', async () => {
    const asked = shown(true)
    const { request, sent } = failing('Failed to fetch')
    expect(await call(request)).toMatchObject({ ok: false, error: { code: 'unavailable' } })
    expect([sent(), asked()]).toEqual([1, 0])
  })

  it('REQ-028 says so when the question is closed, and never asks for what the user did not ask for', async () => {
    const asked = shown(false)
    expect(await call(failing(NOT_SIGNED_IN).request)).toMatchObject({ ok: false, error: { message: 'You are signed out. Try again to sign in.' } })
    expect(await call(failing(NOT_SIGNED_IN).request, { quiet: true })).toMatchObject({ ok: false })
    expect(asked()).toBe(1)
  })

  it('REQ-028 shares one question with the others that failed at the same time', async () => {
    const asked = shown()
    const all = Promise.all([call(failing(NOT_SIGNED_IN).request), call(failing(NOT_SIGNED_IN).request)])
    await new Promise((done) => setTimeout(done, 5))
    settleSignIn(true)
    expect(await all).toEqual([ok(2), ok(2)])
    expect(asked()).toBe(1)
  })

  it('REQ-6106 B8 times out a hung request and reports an unavailable error instead of hanging forever', async () => {
    const hung = () => new Promise<ReturnType<typeof ok<number>>>(() => {})
    const result = await call(hung, { timeoutMs: 30 })
    expect(result).toMatchObject({ ok: false, error: { code: 'unavailable' } })
  })
})
