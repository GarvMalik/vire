/**
 * Stands between the request guard and everything else (REQ-028). While access from other devices is
 * on, a request without a session gets the sign-in page or a 401, and no body is read but a password.
 */
import { NOT_SIGNED_IN } from '~/lib/shared/access'
import { isSignedIn, signIn, signOut, WRONG_WINDOW_MS, SESSION_MS, type Access } from './access.server'
import { signInPage } from './sign-in-page.server'

/** Longer than any form the page can send. */
const MAX_FORM = 4096
const NO_STORE = { 'cache-control': 'no-store' }

const isOutside = (access: Access, request: Request) => request.headers.get('host')?.toLowerCase() === access.host

/** `__Host-` binds the cookie to one address and to HTTPS. The address on the machine itself has no HTTPS. */
const cookieName = (outside: boolean) => (outside ? '__Host-vire' : 'vire-local')

/** What a token begins with. It is hashed with the rest, so it cannot be exchanged. */
const scope = (outside: boolean) => (outside ? 'https' : 'local')

function tokenOf(request: Request, outside: boolean): string | null {
  const name = `${cookieName(outside)}=`
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const pair = part.trim()
    if (pair.startsWith(`${name}${scope(outside)}.`)) return pair.slice(name.length)
  }
  return null
}

const cookie = (outside: boolean, token: string, seconds: number) =>
  `${cookieName(outside)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${outside ? '; Secure' : ''}`

/** Only a plain path inside the app, so that a link cannot send the user elsewhere after signing in. */
const wayBack = (path: string | null): string => (path && /^\/(?!\/)[\w./-]*$/.test(path) && !/\/\/|\.\.|^\/sign-/.test(path) ? path : '/')

const goTo = (path: string, headers: Record<string, string> = {}) => new Response(null, { status: 303, headers: { location: path, ...NO_STORE, ...headers } })

/** The body as text, or null as soon as it is longer than a form can be. */
async function smallBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader()
  if (!reader) return ''
  const parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return Buffer.concat(parts).toString('utf8')
    size += value.length
    if (size > MAX_FORM) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    parts.push(value)
  }
}

export type Gate = { dir: string; access: Access | null; nonce: string; clock: () => number }

/** The answer to give instead of the app's own, or null to let the request through. */
export async function passGate(request: Request, { dir, access, nonce, clock }: Gate): Promise<Response | null> {
  const url = new URL(request.url)
  const { pathname } = url
  const asked = pathname === '/sign-in/state'
  if (!access) return asked ? new Response(null, { status: 204, headers: NO_STORE }) : null

  const outside = isOutside(access, request)
  const token = tokenOf(request, outside)
  const inside = isSignedIn(access, token, clock())
  const page = (next: string, status = 200, said?: 'wrong' | 'wait') =>
    new Response(request.method === 'HEAD' ? null : signInPage({ nonce, next, said }), {
      status,
      // A form sends its Origin only where the page allows it to its own site, and the guard needs it.
      headers: { 'content-type': 'text/html; charset=utf-8', 'referrer-policy': 'same-origin', ...NO_STORE, ...(said === 'wait' ? { 'retry-after': String(WRONG_WINDOW_MS / 1000) } : {}) },
    })

  if (asked) return new Response(null, { status: inside ? 204 : 401, headers: NO_STORE })

  if (pathname === '/sign-in') {
    if (request.method !== 'POST') return inside ? goTo('/') : page(wayBack(url.searchParams.get('next')))
    const body = await smallBody(request)
    if (body === null) return new Response('Too long', { status: 413, headers: NO_STORE })
    const form = new URLSearchParams(body)
    const next = wayBack(form.get('next'))
    const result = await signIn(dir, form.get('password') ?? '', clock, scope(outside))
    if (!result.ok) return page(next, result.why === 'wait' ? 429 : 401, result.why)
    return goTo(next, { 'set-cookie': cookie(outside, result.token, SESSION_MS / 1000) })
  }

  if (!inside) {
    const isPage = request.method === 'GET' && (request.headers.get('accept') ?? '').includes('text/html')
    return isPage ? goTo(`/sign-in?next=${encodeURIComponent(wayBack(pathname))}`) : new Response(NOT_SIGNED_IN, { status: 401, headers: NO_STORE })
  }

  if (pathname === '/sign-out' && request.method === 'POST') {
    const all = url.searchParams.get('all') === '1'
    signOut(dir, token, all)
    return new Response(null, {
      status: 204,
      // Recordings are kept by the browser for a year otherwise.
      headers: { ...NO_STORE, 'clear-site-data': '"cache"', 'set-cookie': cookie(outside, '', 0) },
    })
  }
  return null
}

