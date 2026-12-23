import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { gzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchLink, isPublicAddress, readableText, type FetchOptions } from '~/server/fetch-link.server'

let server: Server
let port: number
const seen: string[] = []

const routes: Record<string, RequestListener> = {
  '/page': (_q, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<html><head><title>Ovi &amp; ikkuna</title><script>steal()</script></head><body><p>Avaa ovea.</p></body></html>'),
  '/gzip': (_q, res) => res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }).end(gzipSync('Hei maailma')),
  '/bomb': (_q, res) => res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' }).end(gzipSync(Buffer.alloc(50 * 1024 * 1024, 'a'))),
  '/big': (_q, res) => res.writeHead(200, { 'content-type': 'text/plain' }).end(Buffer.alloc(3 * 1024 * 1024, 'a')),
  '/image': (_q, res) => res.writeHead(200, { 'content-type': 'image/png' }).end('x'),
  '/to-loopback': (_q, res) => res.writeHead(302, { location: `http://127.0.0.2:${port}/page` }).end(),
  '/to-v6': (_q, res) => res.writeHead(302, { location: `http://[::1]:${port}/page` }).end(),
  '/to-file': (_q, res) => res.writeHead(302, { location: 'file:///etc/passwd' }).end(),
  '/loop': (_q, res) => res.writeHead(302, { location: '/loop' }).end(),
  '/slow': (_q, res) => res.writeHead(200, { 'content-type': 'text/plain' }).write('a'),
}

beforeAll(async () => {
  server = createServer((request, response) => {
    seen.push(`${request.headers.host}${request.url}`)
    routes[request.url ?? '']?.(request, response)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})

/** The test server stands for a public host; every other private address stays refused. */
const local = (extra: FetchOptions = {}): FetchOptions => ({
  ports: [80, 443, port],
  allowed: (a) => a === '127.0.0.1' || isPublicAddress(a),
  resolve: () => Promise.resolve([{ address: '127.0.0.1', family: 4 }]),
  ...extra,
})
const get = (path: string, extra?: FetchOptions) => fetchLink(`http://example.test:${port}${path}`, local(extra))

describe('REQ-021 which addresses are public', () => {
  it.each([
    '127.0.0.1', '127.255.255.254', '0.0.0.0', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '168.63.129.16',
    '::', '::1', 'fe80::1', 'fe80::1%en0', 'fc00::1', 'fd12::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:8.8.8.8', '::127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1', '100::1', 'not-an-address',
  ])('REQ-021 refuses %s', (address) => expect(isPublicAddress(address)).toBe(false))

  it.each(['93.184.215.14', '8.8.8.8', '172.32.0.1', '2606:2800:220:1::1', '2a00:1450:4001::200e'])('REQ-021 allows %s', (address) => expect(isPublicAddress(address)).toBe(true))
})

describe('REQ-021 fetching', () => {
  it.each([
    'file:///etc/passwd', 'ftp://example.com/', 'gopher://example.com/', 'http://example.com:22/', 'https://example.com:8443/', 'http://user:pw@example.com/', 'nonsense',
  ])('REQ-021 refuses %s before any lookup', async (url) => {
    let asked = false
    await expect(fetchLink(url, { resolve: () => Promise.resolve(((asked = true), [])) })).rejects.toThrow()
    expect(asked).toBe(false)
  })

  it.each(['http://127.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://2130706433/', 'http://0x7f.1/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/'])(
    'REQ-021 refuses %s',
    async (url) => {
      await expect(fetchLink(url)).rejects.toThrow('private or reserved')
    },
  )

  it('REQ-021 refuses a name when any of its addresses is private', async () => {
    const resolve = () => Promise.resolve([{ address: '93.184.215.14', family: 4 }, { address: '10.0.0.1', family: 4 }])
    await expect(fetchLink('http://two-faced.test/', { resolve })).rejects.toThrow('private or reserved')
  })

  it('REQ-021 connects to the address it checked, and asks the name only once', async () => {
    const answers = [[{ address: '127.0.0.1', family: 4 }], [{ address: '10.0.0.1', family: 4 }]]
    let calls = 0
    const page = await get('/page', { resolve: () => Promise.resolve(answers[calls++] ?? []) })
    expect(page).toEqual({ title: 'Ovi & ikkuna', text: 'Avaa ovea.' })
    expect(calls).toBe(1)
    expect(seen.at(-1)).toBe(`example.test:${port}/page`)
  })

  it.each(['/to-loopback', '/to-v6'])('REQ-021 checks a redirect again: %s', async (path) => {
    const before = seen.length
    await expect(get(path)).rejects.toThrow('private or reserved')
    expect(seen.length).toBe(before + 1)
  })

  it('REQ-021 follows no redirect to another scheme and not more than three', async () => {
    await expect(get('/to-file')).rejects.toThrow('Only http and https')
    const before = seen.length
    await expect(get('/loop')).rejects.toThrow('too many times')
    expect(seen.length - before).toBe(4)
  })

  it('REQ-021 unpacks, and stops at 2 MB after unpacking', async () => {
    expect((await get('/gzip')).text).toBe('Hei maailma')
    await expect(get('/bomb')).rejects.toThrow('larger than 2 MB')
    await expect(get('/big')).rejects.toThrow('larger than 2 MB')
  })

  it('REQ-021 reads text types only, and gives up in time', async () => {
    await expect(get('/image')).rejects.toThrow('not a page of text')
    await expect(get('/slow', { timeoutMs: 200 })).rejects.toThrow('too long')
    await expect(get('/page', { resolve: () => new Promise(() => {}), timeoutMs: 100 })).rejects.toThrow('too long')
  })

  it('REQ-021 reads a hostile page in one pass', () => {
    const started = performance.now()
    for (const html of ['<'.repeat(500_000), '<script>'.repeat(100_000), '<a '.repeat(200_000), '<!--'.repeat(200_000), '<title>'.repeat(50_000)]) readableText(html)
    expect(performance.now() - started).toBeLessThan(2000)
    expect(readableText('a <b>b</b> 1 < 2 &#x41;&#99999999; &nope; <style>x{}</style>c').text).toBe('a b 1 < 2 A&#99999999; &nope; c')
  })
})
