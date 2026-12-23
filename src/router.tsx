import { createRouter } from '@tanstack/react-router'
import { createIsomorphicFn, getGlobalStartContext } from '@tanstack/react-start'
import { routeTree } from './routeTree.gen'

// The request guard makes a nonce for each request. Without it here, the security policy blocks Start's own scripts.
const cspNonce = createIsomorphicFn()
  .server(() => getGlobalStartContext()?.cspNonce)
  .client(() => undefined)

export function getRouter() {
  const nonce = cspNonce()
  return createRouter({ routeTree, scrollRestoration: true, ...(nonce ? { ssr: { nonce } } : {}) })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
