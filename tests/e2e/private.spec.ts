/** REQ-019 and REQ-006 on the production build. */
import { request as send } from 'node:http'
import type { Page } from '@playwright/test'
import { expect, test } from './helpers'

type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string }

/** fetch() cannot set Host, so this goes through node:http. */
const to = (url: string) => {
  const port = Number(new URL(url).port)
  const raw = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<Reply>((resolve, reject) => {
    const req = send({ host: '127.0.0.1', port, path, method, setHost: false, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (part: string) => (body += part))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
  return { port, raw }
}

/** The address of the server function that a page calls first. */
async function functionPath(page: Page, url: string): Promise<string> {
  const called = page.waitForRequest(/\/_serverFn\//)
  await page.goto(url)
  return new URL((await called).url()).pathname
}

test('REQ-019 refuses other hosts, origins, sites and local apps', async ({ page, shared }) => {
  const { port, raw } = to(shared.url)
  const paths = ['/', '/review', '/health', await functionPath(page, shared.url)]
  const foreign: Record<string, string>[] = [
    { host: 'evil.example' },
    { host: `evil.example:${port}`, origin: `http://evil.example:${port}` },
    { host: '127.0.0.1:9999' },
    { origin: 'http://evil.example' },
    { origin: 'http://127.0.0.1:9999' },
    { origin: 'null' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
  ]
  for (const path of paths) for (const headers of foreign) expect((await raw(path, headers)).status, `${path} ${JSON.stringify(headers)}`).toBe(403)
  expect((await raw('/')).status).toBe(200)
  expect((await raw('/', { host: `localhost:${port}` })).status).toBe(200)
  // A write needs proof that it comes from the app's own page.
  expect((await raw(paths[3] ?? '', {}, 'POST')).status).toBe(403)
  expect((await raw('/', {}, 'DELETE')).status).toBe(405)
})

test('REQ-019 security headers on every page, and a nonce per request', async ({ shared }) => {
  const { raw } = to(shared.url)
  for (const path of ['/', '/review', '/health', '/nothing-here']) {
    const { headers } = await raw(path)
    expect(headers['content-security-policy'], path).toMatch(/default-src 'self'; script-src 'nonce-[^']+' 'strict-dynamic'; style-src 'self';/)
    expect(headers['content-security-policy']).toMatch(/object-src 'none'; base-uri 'none'.*frame-ancestors 'none'/)
    expect(headers['content-security-policy']).not.toContain('unsafe')
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['referrer-policy']).toBe('no-referrer')
  }
  const [one, two] = [await raw('/'), await raw('/')]
  expect(one.headers['content-security-policy']).not.toBe(two.headers['content-security-policy'])
  const nonce = /'nonce-([^']+)'/.exec(String(one.headers['content-security-policy']))?.[1] ?? 'none'
  const scripts = one.body.match(/<script[^>]*>/g) ?? []
  expect(scripts.length).toBeGreaterThan(0)
  for (const script of scripts) expect(script).toContain(nonce)
})

test('REQ-006 the answer is in neither the HTML nor the page before reveal', async ({ page, shared }) => {
  const { raw } = to(shared.url)
  expect((await raw('/review')).body).not.toMatch(/pöyd|osoit|omena|bussi|tapaan|suggest/)
  const problems: string[] = []
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()))
  page.on('pageerror', (e) => problems.push(e.message))
  await page.goto(`${shared.url}/review`)
  await expect(page.locator('#card-prompt')).toContainText('Kirja on')
  expect(await page.content()).not.toContain('pöydällä')
  expect(await page.locator('body').ariaSnapshot()).not.toContain('pöydällä')
  expect(problems).toEqual([])
})
