import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { modeFromEnv, resolveDataDir } from '~/db/datadir.server'
import { passGate } from '~/server/access-gate.server'
import { readAccess, type Access } from '~/server/access.server'
import { bodyExceedsLimit, checkRequest, newNonce, securityHeaders, serverPort } from '~/server/request-guard.server'

/** Runs before everything: refuses foreign requests, asks for the password where one is set, then adds the headers and the CSP nonce. */
const requestGuard = createMiddleware().server(async ({ next, request }) => {
  const dev = import.meta.env.DEV
  const port = serverPort(process.env, dev)
  const nonce = newNonce()
  let access: Access | null = null
  const protect = (response: Response) => {
    // The sign-in page has a referrer policy of its own.
    const own = response.headers.get('referrer-policy')
    for (const [name, value] of securityHeaders({ nonce, dev, port, guarded: access !== null })) response.headers.set(name, value)
    if (own) response.headers.set('referrer-policy', own)
    // After signing out, the way back in the browser must not show the pages again.
    if (access && !response.headers.has('cache-control')) response.headers.set('cache-control', 'no-store')
    return response
  }

  const dir = resolveDataDir(modeFromEnv())
  try {
    access = readAccess(dir)
  } catch {
    // Without the file nobody can tell who may come in, so nobody may.
    console.error(JSON.stringify({ fn: 'access', name: 'unreadable', code: 'unavailable' }))
    return protect(new Response('Vire cannot read access.json in its data folder. On the Mac, run: pnpm phone off', { status: 503 }))
  }

  const verdict = checkRequest(request.method, request.headers, port, access?.host ?? null)
  if (!verdict.allowed) return protect(new Response('Forbidden', { status: verdict.status }))

  try {
    const answer = await passGate(request, { dir, access, nonce, clock: Date.now })
    if (answer) return protect(answer)
    // Only now: who may not come in has no body read (R7.1.1). The sign-in form has a small limit of its own.
    if (await bodyExceedsLimit(request)) return protect(new Response('Payload Too Large', { status: 413 }))
    // src/router.tsx reads the nonce from here and hands it to the framework's scripts.
    const result = await next({ context: { cspNonce: nonce } })
    protect(result.response)
    return result
  } catch (error) {
    if (error instanceof Response || request.signal.aborted) throw error
    // The error object can hold captured text, so only its name is logged.
    console.error(JSON.stringify({ fn: 'request', name: error instanceof Error ? error.name : 'unknown', code: 'internal' }))
    return protect(new Response('Internal Server Error', { status: 500 }))
  }
})

/** A custom start file turns the automatic CSRF check off, so it is registered here. */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

export const startInstance = createStart(() => ({ requestMiddleware: [requestGuard, csrf] }))
