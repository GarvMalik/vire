import { describe, expect, it } from 'vitest'
import { bodyExceedsLimit, checkRequest, contentSecurityPolicy, newNonce, serverPort } from '~/server/request-guard.server'

const port = 4310
const own = `127.0.0.1:${port}`
const check = (method: string, headers: Record<string, string>) => checkRequest(method, new Headers(headers), port).allowed

describe('REQ-019 request guard', () => {
  it('accepts its two own hosts and no other', () => {
    expect(check('GET', { host: own })).toBe(true)
    expect(check('GET', { host: `LocalHost:${port}` })).toBe(true)
    for (const host of [`evil.test:${port}`, '127.0.0.1', `127.0.0.1:${port + 1}`, `[::1]:${port}`, `0.0.0.0:${port}`]) {
      expect(check('GET', { host }), host).toBe(false)
    }
    expect(check('GET', {})).toBe(false)
  })
  it('refuses a forged Host even with a matching Origin', () => {
    expect(check('POST', { host: 'evil.test', origin: 'http://evil.test', 'sec-fetch-site': 'same-origin' })).toBe(false)
  })
  it('refuses a foreign or null Origin', () => {
    for (const origin of ['http://evil.test', `https://${own}`, `http://localhost:${port}`, `http://127.0.0.1:${port + 1}`, 'null']) {
      expect(check('GET', { host: own, origin }), origin).toBe(false)
    }
  })
  it('refuses other sites and other local ports, also for navigation', () => {
    for (const site of ['cross-site', 'same-site', 'junk']) {
      expect(check('GET', { host: own, 'sec-fetch-site': site, 'sec-fetch-mode': 'navigate' }), site).toBe(false)
    }
    expect(check('GET', { host: own, 'sec-fetch-site': 'none' })).toBe(true)
    expect(check('GET', { host: own, 'sec-fetch-site': 'same-origin' })).toBe(true)
  })
  it('needs a same-origin signal on POST', () => {
    expect(check('POST', { host: own })).toBe(false)
    expect(check('POST', { host: own, 'sec-fetch-site': 'none' })).toBe(false)
    expect(check('POST', { host: own, 'sec-fetch-site': 'none', origin: `http://${own}` })).toBe(false)
    expect(check('POST', { host: own, referer: `http://${own}/` })).toBe(false)
    expect(check('POST', { host: own, origin: `http://${own}` })).toBe(true)
    expect(check('POST', { host: own, 'sec-fetch-site': 'same-origin' })).toBe(true)
  })
  it('refuses a body longer than any import, before reading it', () => {
    const post = (length: number) => checkRequest('POST', new Headers({ host: own, 'sec-fetch-site': 'same-origin', 'content-length': String(length) }), port)
    expect(post(400_000_000)).toEqual({ allowed: true })
    expect(post(5_000_000_000)).toEqual({ allowed: false, status: 413 })
  })
  it('REQ-6101 rejects a chunked POST body without content-length when bytes exceed the limit', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(64))
        controller.enqueue(new Uint8Array(64))
        controller.close()
      },
    })
    const req = new Request(`http://${own}/_serverFn/test`, { method: 'POST', body: stream, duplex: 'half' } as RequestInit)
    expect(await bodyExceedsLimit(req, 100)).toBe(true)
    const small = new Request(`http://${own}/_serverFn/test`, { method: 'POST', body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(20)); c.close() } }), duplex: 'half' } as RequestInit)
    expect(await bodyExceedsLimit(small, 100)).toBe(false)
  })
  it('allows no other method', () => {
    for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
      expect(checkRequest(method, new Headers({ host: own, 'sec-fetch-site': 'same-origin' }), port)).toEqual({
        allowed: false,
        status: 405,
      })
    }
  })
  it('takes the port from the environment, and a fixed one in development', () => {
    expect(serverPort({ PORT: '4310' }, false)).toBe(4310)
    expect(serverPort({ PORT: '1', NITRO_PORT: '2' }, false)).toBe(2)
    expect(serverPort({}, false)).toBe(3000)
    expect(serverPort({ PORT: '9999' }, true)).toBe(4300)
  })
})

describe('REQ-019 content security policy', () => {
  it('runs scripts by nonce only and opens nothing extra in production', () => {
    const csp = contentSecurityPolicy({ nonce: 'abc', dev: false, port })
    expect(csp).toContain("script-src 'nonce-abc' 'strict-dynamic';")
    expect(csp).not.toMatch(/unsafe|ws:/)
  })
  it('adds only the reload socket and injected styles in development', () => {
    const csp = contentSecurityPolicy({ nonce: 'abc', dev: true, port })
    expect(csp).toContain(`connect-src 'self' ws://127.0.0.1:${port} ws://localhost:${port};`)
    expect(csp).toContain("script-src 'nonce-abc' 'strict-dynamic';")
  })
  it('makes a fresh nonce each time', () => {
    expect(new Set(Array.from({ length: 50 }, newNonce)).size).toBe(50)
  })
})

describe('REQ-019 exports', () => {
  const get = (headers: Record<string, string>) => checkRequest('GET', new Headers({ host: '127.0.0.1:4310', ...headers }), 4310).allowed

  it('REQ-019 a click in the app starts a download, and a link from elsewhere or a foreign Host does not', () => {
    expect(get({ 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' })).toBe(true)
    expect(get({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })).toBe(false)
    expect(get({ 'sec-fetch-site': 'same-site' })).toBe(false)
    expect(get({ host: 'evil.test', 'sec-fetch-site': 'same-origin' })).toBe(false)
    expect(get({ origin: 'http://evil.test' })).toBe(false)
  })
})
