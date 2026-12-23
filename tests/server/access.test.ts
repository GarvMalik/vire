import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('~/styles/app.css?url', () => ({ default: '/assets/app.css' }))
import { ACCESS_FILE, deviceCount, forgetWrongPasswords, isSignedIn, OutsideHost, readAccess, SESSION_MS, signIn, signOut, turnOff, turnOn, WRONG_LIMIT, WRONG_WINDOW_MS } from '~/server/access.server'
import { passGate } from '~/server/access-gate.server'
import { checkRequest } from '~/server/request-guard.server'

const HOST = 'mac.example.ts.net'
const PASSWORD = 'pöllö lentää yöllä'
const NOW = Date.UTC(2026, 11, 24)
let dir: string

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'vire-access-'))
  forgetWrongPasswords()
  await turnOn(dir, HOST, PASSWORD)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const enter = async (now = NOW) => {
  const result = await signIn(dir, PASSWORD, () => now, 'https')
  if (!result.ok) throw new Error(result.why)
  return result.token
}
const on = () => {
  const access = readAccess(dir)
  if (!access) throw new Error('off')
  return access
}
const gate = (path: string, init: RequestInit = {}, host = HOST, now = NOW) =>
  passGate(new Request(`http://127.0.0.1${path}`, { ...init, headers: { host, ...(init.headers as Record<string, string>) } }), { dir, access: readAccess(dir), nonce: 'n', clock: () => now })
const form = (fields: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(fields).toString() })

describe('REQ-028 password and sessions', () => {
  it('REQ-028 keeps neither the password nor a session, only hashes, in a file for the user alone', async () => {
    const token = await enter()
    const text = readFileSync(join(dir, ACCESS_FILE), 'utf8')
    expect(text).not.toContain(PASSWORD)
    expect(text).not.toContain(token)
    expect(statSync(join(dir, ACCESS_FILE)).mode & 0o777).toBe(0o600)
  })

  it('REQ-028 two devices that build ö differently have the same password, and a near one is wrong', async () => {
    expect((await signIn(dir, PASSWORD.normalize('NFD'), () => NOW, 'https')).ok).toBe(true)
    for (const near of [PASSWORD.toUpperCase(), `${PASSWORD} `, '', 'a'.repeat(5000)]) expect(await signIn(dir, near, () => NOW, 'https')).toEqual({ ok: false, why: 'wrong' })
  })

  it('REQ-028 a session ends after 30 days, by signing out, and with a new password', async () => {
    const [a, b] = [await enter(), await enter()]
    expect(deviceCount(on(), NOW)).toBe(2)
    expect([isSignedIn(on(), a, NOW + SESSION_MS - 1), isSignedIn(on(), a, NOW + SESSION_MS)]).toEqual([true, false])
    signOut(dir, a, false)
    expect([isSignedIn(on(), a, NOW), isSignedIn(on(), b, NOW)]).toEqual([false, true])
    await turnOn(dir, HOST, 'another long password')
    expect(isSignedIn(on(), b, NOW)).toBe(false)
    const c = await signIn(dir, 'another long password', () => NOW, 'https')
    signOut(dir, null, true)
    expect(c.ok && isSignedIn(on(), c.token, NOW)).toBe(false)
  })

  it('REQ-028 guesses sent together count one by one, and after five even the right password waits', async () => {
    const token = await enter()
    const all = await Promise.all(Array.from({ length: 8 }, () => signIn(dir, 'not the password', () => NOW, 'https')))
    expect(all.map((r) => !r.ok && r.why)).toEqual([...Array<string>(WRONG_LIMIT).fill('wrong'), 'wait', 'wait', 'wait'])
    expect(await signIn(dir, PASSWORD, () => NOW + WRONG_WINDOW_MS - 1, 'https')).toEqual({ ok: false, why: 'wait' })
    expect(isSignedIn(on(), token, NOW)).toBe(true)
    expect((await signIn(dir, PASSWORD, () => NOW + WRONG_WINDOW_MS, 'https')).ok).toBe(true)
  }, 20_000)

  it('REQ-028 a guess that was held back does not wipe the count', async () => {
    // As over the network: the requests arrive first, and their bodies are finished newest first.
    let time = NOW
    const clock = () => ++time
    const bodies: (() => void)[] = []
    const held = Array.from({ length: 10 }, (_, i) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          bodies.push(() => {
            c.enqueue(new TextEncoder().encode(`password=${i === 0 ? encodeURIComponent(PASSWORD) : 'not+the+password'}`))
            c.close()
          })
        },
      })
      return passGate(new Request('http://127.0.0.1/sign-in', { method: 'POST', body, duplex: 'half', headers: { host: HOST } } as RequestInit), { dir, access: readAccess(dir), nonce: 'n', clock })
    })
    const answers: number[] = []
    for (const [i, finish] of [...bodies.entries()].reverse()) {
      finish()
      answers.push((await held[i])?.status ?? 0)
    }
    expect(answers).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429])
  }, 20_000)

  it('REQ-028 a new password ends the wait', async () => {
    for (let i = 0; i < WRONG_LIMIT; i++) await signIn(dir, 'not the password', () => NOW, 'https')
    expect(await signIn(dir, PASSWORD, () => NOW, 'https')).toEqual({ ok: false, why: 'wait' })
    await turnOn(dir, HOST, 'another long password')
    expect((await signIn(dir, 'another long password', () => NOW, 'https')).ok).toBe(true)
  }, 20_000)

  it('REQ-028 refuses a short password and an address that is not a name', async () => {
    await expect(turnOn(dir, HOST, 'short')).rejects.toThrow('12 to 200')
    for (const wrong of ['localhost', '127.0.0.1', '100.64.0.1', 'mac.ts.net:443', 'https://mac.ts.net', 'MAC.ts.net', 'a..b', '-a.net', '']) expect(OutsideHost.safeParse(wrong).success, wrong).toBe(false)
  })

  it('REQ-028 no file means off, and a file that cannot be read is not taken for off', () => {
    writeFileSync(join(dir, ACCESS_FILE), '{"version":1}')
    expect(() => readAccess(dir)).toThrow()
    writeFileSync(join(dir, ACCESS_FILE), '')
    expect(() => readAccess(dir)).toThrow()
    turnOff(dir)
    expect(existsSync(join(dir, ACCESS_FILE))).toBe(false)
    expect(readAccess(dir)).toBeNull()
    chmodSync(dir, 0o700)
  })
})

describe('REQ-028 the gate', () => {
  it('REQ-028 lets nothing through without a session: a page goes to sign in, all else is a 401', async () => {
    const page = await gate('/memory', { headers: { accept: 'text/html' } })
    expect([page?.status, page?.headers.get('location')]).toEqual([303, '/sign-in?next=%2Fmemory'])
    for (const [path, init] of [['/_serverFn/abc', {}], ['/_serverFn/abc', { method: 'POST', body: '{}' }], ['/export/json', {}], ['/audio/abc', {}], ['/health', {}], ['/sign-out', { method: 'POST' }]] as [string, RequestInit][])
      expect((await gate(path, init))?.status, path).toBe(401)
    // The address on the machine itself is no way round it.
    expect((await gate('/export/json', {}, '127.0.0.1:4310'))?.status).toBe(401)
  })

  it('REQ-028 the right password gives a cookie that scripts and other sites cannot use', async () => {
    const answer = await gate('/sign-in', form({ password: PASSWORD, next: '/words' }))
    expect([answer?.status, answer?.headers.get('location')]).toEqual([303, '/words'])
    const cookie = answer?.headers.get('set-cookie') ?? ''
    expect(cookie).toMatch(/^__Host-vire=https\.[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/)
    const value = cookie.split(';')[0]!
    expect(await gate('/memory', { headers: { cookie: `a=b; ${value}` } })).toBeNull()
    expect((await gate('/memory', { headers: { cookie: value } }, HOST, NOW + SESSION_MS))?.status).toBe(401)
    // What was made for one address says nothing at the other, under either name.
    const token = value.slice(value.indexOf('=') + 1)
    for (const other of [value, `vire-local=${token}`, `vire-local=${token.replace('https.', 'local.')}`]) expect((await gate('/memory', { headers: { cookie: other } }, '127.0.0.1:4310'))?.status, other).toBe(401)
    const out = await gate('/sign-out', { method: 'POST', headers: { cookie: value } })
    expect([out?.headers.get('set-cookie')?.includes('Max-Age=0'), out?.headers.get('clear-site-data')]).toEqual([true, '"cache"'])
    expect((await gate('/memory', { headers: { cookie: value } }))?.status).toBe(401)
  })

  it('REQ-028 a wrong password says so and gives no cookie, and a long body is not read to its end', async () => {
    const answer = await gate('/sign-in', form({ password: 'not the password' }))
    expect([answer?.status, answer?.headers.get('set-cookie')]).toEqual([401, null])
    expect(await answer?.text()).toContain('That is not the password.')
    expect((await gate('/sign-in', form({ password: 'x'.repeat(10_000) })))?.status).toBe(413)
  })

  it('REQ-028 the way back stays inside the app and cannot carry markup', async () => {
    for (const next of ['//evil.test', 'https://evil.test', '/\\evil.test', '/a"><script>', 'javascript:alert(1)', '/sign-in', '/..//evil.test', '/a//b']) {
      expect(await (await gate(`/sign-in?next=${encodeURIComponent(next)}`))?.text(), next).toContain('name="next" value="/"')
      forgetWrongPasswords()
    }
    expect((await gate('/sign-in', form({ password: PASSWORD, next: '//evil.test' })))?.headers.get('location')).toBe('/')
  })

  it('REQ-028 stays out of the way while access is off', async () => {
    turnOff(dir)
    expect(await gate('/memory')).toBeNull()
    expect((await gate('/sign-in/state'))?.status).toBe(204)
  })
})

describe('REQ-028 the request guard', () => {
  const check = (headers: Record<string, string>, outside: string | null = HOST, method = 'GET') => checkRequest(method, new Headers(headers), 4310, outside).allowed

  it('REQ-028 accepts the one outside address, with HTTPS as its origin', () => {
    expect(check({ host: HOST, 'x-forwarded-for': '100.64.0.2' })).toBe(true)
    expect(check({ host: HOST }, null)).toBe(false)
    expect(check({ host: `evil.${HOST}` })).toBe(false)
    expect(check({ host: HOST, origin: `https://${HOST}` }, HOST, 'POST')).toBe(true)
    expect(check({ host: HOST, origin: `http://${HOST}` }, HOST, 'POST')).toBe(false)
    expect(check({ host: HOST, origin: 'https://evil.test' }, HOST, 'POST')).toBe(false)
  })

  it('REQ-028 refuses what comes from the public internet through Funnel', () => {
    expect(check({ host: HOST, 'tailscale-funnel-request': '?1' })).toBe(false)
  })

  it('REQ-028 refuses the local address when a proxy brings it, with access on or off', () => {
    for (const name of ['X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Proto', 'Forwarded', 'Via', 'Tailscale-User-Login'])
      for (const outside of [HOST, null]) expect(check({ host: '127.0.0.1:4310', [name]: 'x' }, outside), name).toBe(false)
  })
})
