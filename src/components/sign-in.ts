/** Signing in again without leaving the page (REQ-028). An app on a phone's home screen has no other tab to do it in. */
let ask: ((open: boolean) => void) | null = null
let asking: { answer: Promise<boolean>; settle: (signedIn: boolean) => void } | null = null

/** The shell says how the question is shown. */
export function onSignInAsked(show: (open: boolean) => void): () => void {
  ask = show
  return () => {
    ask = null
    settleSignIn(false)
  }
}

/** Resolves when the user has signed in, or has closed the question. Several requests at once share one question. */
export function askToSignIn(): Promise<boolean> {
  if (!ask) return Promise.resolve(false)
  if (!asking) {
    let settle: (signedIn: boolean) => void = () => undefined
    const answer = new Promise<boolean>((resolve) => (settle = resolve))
    asking = { answer, settle }
    ask(true)
  }
  return asking.answer
}

export function settleSignIn(signedIn: boolean) {
  asking?.settle(signedIn)
  asking = null
  ask?.(false)
}

export const isSignedOut = () => fetch('/sign-in/state').then((r) => r.status === 401)

export async function signIn(password: string): Promise<'in' | 'wrong' | 'wait' | 'unreachable'> {
  try {
    // The answer to a right password is a redirect, which is not followed: only its cookie matters.
    const response = await fetch('/sign-in', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ password }) })
    if (response.type === 'opaqueredirect') return 'in'
    if (response.status === 401) return 'wrong'
    return response.status === 429 ? 'wait' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}
