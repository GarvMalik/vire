/**
 * The pure half of the request guard (REQ-019, architecture.md section 9). `src/start.ts` runs it
 * before every page, server route and server function. Static files are served by Nitro and do not
 * pass through here.
 */

export type Verdict = { allowed: true } | { allowed: false; status: 403 | 405 | 413 }

/** Room for the longest import (IMPORT_LIMIT) when every character takes four bytes, and its envelope. */
export const MAX_BODY = 450_000_000

/**
 * Counts bytes on a cloned body stream when `content-length` is omitted on a POST request, aborting
 * as soon as the limit is exceeded so chunked requests cannot bypass `MAX_BODY`.
 */
export async function bodyExceedsLimit(request: Request, maxBytes = MAX_BODY): Promise<boolean> {
  if (request.method !== 'POST' || request.headers.has('content-length') || !request.body) return false
  const reader = request.clone().body?.getReader()
  if (!reader) return false
  let seen = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return false
      seen += value.byteLength
      if (seen > maxBytes) {
        await reader.cancel()
        return true
      }
    }
  } catch {
    return false
  }
}

const DEV_PORT = 4300 // vite.config.ts reads VIRE_DEV_PORT too
const NITRO_DEFAULT_PORT = 3000

/** The port this process was told to listen on. It is never taken from the request. */
export function serverPort(env: Record<string, string | undefined>, dev: boolean): number {
  if (dev) return Number(env.VIRE_DEV_PORT) || DEV_PORT
  return Number(env.NITRO_PORT || env.PORT) || NITRO_DEFAULT_PORT
}

const ownHosts = (port: number) => [`127.0.0.1:${port}`, `localhost:${port}`]

/** What a proxy adds. Someone who comes through one can still claim the local address as the Host. */
const FROM_A_PROXY = ['forwarded', 'via', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'tailscale-user-login']

/** `outside`: the one address besides its own at which this process may be asked, over HTTPS (REQ-028). */
export function checkRequest(method: string, headers: Headers, port: number, outside: string | null = null): Verdict {
  const refuse = (status: 403 | 405 | 413 = 403): Verdict => ({ allowed: false, status })

  // A rebound DNS name arrives with its own Host, however well its Origin matches.
  const host = headers.get('host')?.toLowerCase()
  if (!host) return refuse()
  // Funnel would open the address to the whole internet. Tailscale is said to mark such requests like this; its
  // documentation does not say so, which makes this a second line and not a promise.
  if (headers.has('tailscale-funnel-request')) return refuse()
  const isOutside = outside !== null && host === outside
  if (!isOutside && (!ownHosts(port).includes(host) || FROM_A_PROXY.some((name) => headers.has(name)))) return refuse()

  const origin = headers.get('origin')
  if (origin !== null && origin !== `${isOutside ? 'https' : 'http'}://${host}`) return refuse()

  // `same-site` is another port on this machine. Following a link from another site is refused too.
  const site = headers.get('sec-fetch-site')
  if (site !== null && site !== 'same-origin' && site !== 'none') return refuse()

  // Reads change nothing. Browsers send Sec-Fetch-Site to loopback addresses, so a GET with no
  // headers comes from curl or a health check, and a local program could forge any header anyway.
  if (method === 'GET' || method === 'HEAD') return { allowed: true }

  if (method !== 'POST') return refuse(405)
  // A write needs proof that our own page sent it. Missing headers are not proof, nor is `none`.
  const sameOrigin = site === 'same-origin' || (site === null && origin !== null)
  if (!sameOrigin) return refuse()
  return Number(headers.get('content-length') ?? 0) > MAX_BODY ? refuse(413) : { allowed: true }
}

export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
}

export function contentSecurityPolicy({ nonce, dev, port }: { nonce: string; dev: boolean; port: number }): string {
  // Vite's hot reload socket, in development only.
  const sockets = dev ? ownHosts(port).map((host) => ` ws://${host}`).join('') : ''
  return [
    "default-src 'self'",
    // 'strict-dynamic' ignores 'self': only a script with the nonce runs, and what it imports.
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    // Vite injects <style> elements in development. The build ships a stylesheet file.
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    `connect-src 'self'${sockets}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function securityHeaders(options: { nonce: string; dev: boolean; port: number; guarded?: boolean }): [string, string][] {
  return [
    // A browser that has seen the outside address once never tries it without HTTPS. Over HTTP it ignores this.
    ...(options.guarded ? ([['strict-transport-security', 'max-age=31536000']] as [string, string][]) : []),
    ['content-security-policy', contentSecurityPolicy(options)],
    ['x-content-type-options', 'nosniff'],
    ['referrer-policy', 'no-referrer'],
    ['cross-origin-resource-policy', 'same-origin'],
    ['x-frame-options', 'DENY'],
  ]
}
