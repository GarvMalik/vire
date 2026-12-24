/** REQ-028: Vire behind a proxy with HTTPS on the same machine, as Tailscale Serve is, opened from another device. */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { request as ask } from 'node:http'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Browser } from '@playwright/test'
import { clean } from './clean'
import { DAY, expect, gotoReady, test, type App } from './helpers'

const HOST = 'mac.example.ts.net'
const PASSWORD = 'correct horse battery'
const phone = (app: App, args: string[], input = '') =>
  execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/server/access-cli.ts', ...args], { env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: app.dir }, input, encoding: 'utf8' })

/** Ends HTTPS and passes everything on with the Host it was asked for, and with the headers a proxy adds. */
async function proxyTo(app: App) {
  const keys = mkdtempSync(join(tmpdir(), 'vire-cert-'))
  const [key, cert] = [join(keys, 'key.pem'), join(keys, 'cert.pem')]
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', `/CN=${HOST}`, '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const port = Number(new URL(app.url).port)
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (from, to) => {
    const headers = { ...from.headers, 'x-forwarded-for': '100.64.0.2', 'x-forwarded-proto': 'https', 'x-forwarded-host': from.headers.host }
    const onward = ask({ host: '127.0.0.1', port, method: from.method, path: from.url, headers }, (answer) => {
      to.writeHead(answer.statusCode ?? 502, answer.headers)
      answer.pipe(to)
    })
    onward.on('error', () => to.destroy())
    from.pipe(onward)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return {
    port: (server.address() as AddressInfo).port,
    close: () => {
      server.closeAllConnections()
      server.close()
      rmSync(keys, { recursive: true, force: true })
    },
  }
}

test('REQ-028 a phone signs in, studies and signs out, and nothing is answered before', async ({ app, page }) => {
  await gotoReady(page, app.url)
  expect(phone(app, [])).toContain('Off.')
  expect(phone(app, ['on', `https://${HOST}/`], `${PASSWORD}\n${PASSWORD}\n`)).toContain('On.')
  const proxy = await proxyTo(app)
  let browser: Browser | undefined
  try {
    browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${proxy.port}`] })
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const device = await context.newPage()
    const site = `https://${HOST}`

    await device.goto(`${site}/memory`)
    await expect(device).toHaveURL(`${site}/sign-in?next=%2Fmemory`)
    await expect(device.getByLabel('Password')).toBeFocused()
    await clean(device, 'the sign-in page')
    // Its styles are found only if the stylesheet looks in its file.
    expect((await device.getByRole('heading', { name: 'Vire' }).boundingBox())?.y).toBeGreaterThan(40)
    await device.getByLabel('Password').fill('not the password')
    await device.getByRole('button', { name: 'Sign in' }).click()
    await expect(device.getByRole('alert')).toHaveText('That is not the password.')
    await clean(device, 'the sign-in page after a wrong password')
    expect(await context.cookies()).toEqual([])
    // Through the proxy, claiming to be on the Mac itself.
    for (const host of [HOST, new URL(app.url).host]) {
      const status = await new Promise<number | undefined>((done) =>
        ask({ host: '127.0.0.1', port: Number(new URL(app.url).port), path: '/export/json', headers: { host, 'x-forwarded-for': '100.64.0.2' } }, (r) => done(r.resume().statusCode)).end(),
      )
      expect(status).toBe(host === HOST ? 401 : 403)
    }

    await device.getByLabel('Password').fill(PASSWORD)
    await device.getByRole('button', { name: 'Sign in' }).click()
    await expect(device).toHaveURL(`${site}/memory`)
    await expect(device.getByRole('heading', { level: 1, name: 'Memory' })).toBeVisible()
    expect((await context.cookies()).map((c) => [c.name, c.httpOnly, c.secure, c.sameSite])).toEqual([['__Host-vire', true, true, 'Strict']])

    // A write, through the framework's own check of the origin as well.
    await gotoReady(device, `${site}/review`)
    const knowBtn = device.getByRole('button', { name: /I already know this/ })
    if (await knowBtn.isVisible().catch(() => false)) await knowBtn.click()
    await device.getByRole('button', { name: 'Show answer' }).click()
    await device.getByRole('group', { name: 'How well did you remember it?' }).getByRole('button', { name: /Good/ }).click()
    await expect(device.getByRole('button', { name: /^Undo/ })).toBeVisible()

    await gotoReady(device, `${site}/settings?tab=devices`)
    const devices = device.getByRole('region', { name: 'Other devices' })
    await expect(devices).toContainText('Only this device is signed in.')
    await clean(device, 'settings with other devices')
    await devices.getByRole('button', { name: 'Sign out here' }).click()
    await expect(device).toHaveURL(`${site}/sign-in`)
    await device.goBack()
    await expect(device.getByLabel('Password')).toBeVisible()
  } finally {
    await browser?.close()
    proxy.close()
  }
})

test('REQ-028 the Mac signs in too, an ended session says so, and off means off', async ({ app, page }) => {
  await gotoReady(page, `${app.url}/settings?tab=devices`)
  await expect(page.getByRole('region', { name: 'Other devices' })).toContainText('Off. Only this Mac can open Vire.')
  await page.getByRole('tab', { name: 'Study' }).click()
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible()
  phone(app, ['on', HOST], `${PASSWORD}\n${PASSWORD}\n`)
  // The page was open already: what it asks for now is refused, and it says why.
  await page.getByRole('button', { name: 'Save settings' }).click()
  const again = page.getByRole('dialog', { name: 'Sign in again' })
  await expect(again.getByLabel('Password')).toBeFocused()
  await clean(page, 'signing in again on the page')
  await page.keyboard.press('Escape')
  await expect(page.getByText('You are signed out. Try again to sign in.')).toBeVisible()
  await page.getByRole('button', { name: 'Save settings' }).click()
  await again.getByLabel('Password').fill('not the password')
  await page.keyboard.press('Enter')
  await expect(again.getByRole('alert')).toHaveText('That is not the password.')
  await expect(again.getByLabel('Password')).toHaveAccessibleDescription('That is not the password.')
  await again.getByLabel('Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(again).toHaveCount(0)
  await expect(page.getByText('You are signed out. Try again to sign in.')).toHaveCount(0)

  // A download says why it does not come, and comes after signing in.
  await page.getByRole('tab', { name: 'Data & recovery' }).click()
  await expect(page.getByRole('link', { name: 'Everything (JSON)' })).toBeVisible()
  for (const [link, ending] of [['Everything (JSON)', /\.json$/], ['Template to fill in', /\.csv$/]] as const) {
    phone(app, ['sign-out'])
    await page.getByRole('link', { name: link }).click()
    await expect(again).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('You are signed out. Try again to sign in.')).toBeVisible()
    const file = page.waitForEvent('download')
    await page.getByRole('link', { name: link }).click()
    await again.getByLabel('Password').fill(PASSWORD)
    await page.keyboard.press('Enter')
    expect((await file).suggestedFilename()).toMatch(ending)
    await expect(page.getByText('You are signed out. Try again to sign in.')).toHaveCount(0)
  }
  phone(app, ['sign-out'])

  await page.goto(app.url)
  expect((await page.getByLabel('Password').boundingBox())?.width).toBeLessThan(441)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  await app.later(31 * DAY)
  await page.goto(app.url)
  await expect(page.getByLabel('Password')).toBeVisible()

  // The command for a lost phone: whoever was signed in is not any more.
  await page.getByLabel('Password').fill(PASSWORD)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
  expect(phone(app, [])).toContain('Signed in: 1.')
  phone(app, ['sign-out'])
  await page.goto(app.url)
  await expect(page.getByLabel('Password')).toBeVisible()

  phone(app, ['off'])
  await page.goto(app.url)
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
})
