import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { checkRequest, newNonce, securityHeaders, serverPort } from '~/server/request-guard.server'

/** Runs before everything: refuses foreign requests, then adds the headers and the CSP nonce. */
const requestGuard = createMiddleware().server(async ({ next, request }) => {
  const dev = import.meta.env.DEV
  const port = serverPort(process.env, dev)
  const nonce = newNonce()
  const protect = (response: Response) => {
    for (const [name, value] of securityHeaders({ nonce, dev, port })) response.headers.set(name, value)
    return response
  }

  const verdict = checkRequest(request.method, request.headers, port)
  if (!verdict.allowed) return protect(new Response('Forbidden', { status: verdict.status }))

  try {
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
