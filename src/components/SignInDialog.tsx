import { useId, useRef, useState } from 'react'
import { UNREACHABLE } from './call'
import { settleSignIn, signIn } from './sign-in'
import { Button } from './ui/Button'
import { Dialog } from './ui/Dialog'
import { TextField } from './ui/Field'
import { SIGN_IN_SAID } from '~/lib/shared/access'

/** Shown over the page when its session has ended. What was asked for goes on after signing in. */
export function SignInDialog() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const said = useId()
  async function submit() {
    if (busy) return
    setBusy(true)
    const result = await signIn(field.current?.value ?? '')
    setBusy(false)
    if (result === 'in') return settleSignIn(true)
    setError(result === 'unreachable' ? UNREACHABLE : SIGN_IN_SAID[result])
    field.current?.select()
  }
  return (
    <Dialog title="Sign in again" onClose={() => settleSignIn(false)}>
      <p className="type-body text-ink-muted">This device is signed out. What you were doing is still here, and goes on when you have signed in.</p>
      <form
        className="mt-6 flex flex-col items-start gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <TextField ref={field} label="Password" type="password" autoComplete="current-password" required maxLength={200} data-first-focus="" className="w-full" {...(error ? { 'aria-invalid': true, 'aria-describedby': said } : {})} />
        <p id={said} role="alert" className="type-body text-terracotta">
          {error}
        </p>
        <Button type="submit" variant="primary" aria-disabled={busy}>
          Sign in
        </Button>
      </form>
    </Dialog>
  )
}
