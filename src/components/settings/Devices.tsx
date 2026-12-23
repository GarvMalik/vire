import { useState } from 'react'
import { accessApi } from '../access-client'
import { Button } from '../ui/Button'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'

/** Says whether another device can open Vire, and ends sessions (REQ-028). It cannot turn access on: that needs the machine itself. */
export function Devices() {
  const { state, retry } = useLoad('access', () => accessApi.getAccess())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function signOut(all: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    const done = await fetch(`/sign-out${all ? '?all=1' : ''}`, { method: 'POST' }).then((r) => r.ok || r.status === 401, () => false)
    if (done) return window.location.assign('/sign-in')
    setBusy(false)
    setError("Couldn't reach Vire, so nothing was changed. Try again.")
  }

  if (state.status === 'loading') return <Skeleton />
  if (state.status === 'error') return <Failed message={state.message} onRetry={retry} />
  const { host, devices } = state.data
  if (!host)
    return (
      <p className="max-w-measure type-body">
        Off. Only this Mac can open Vire. To use it on your phone, follow “On your phone” in the README: it needs Tailscale and a password, and is turned on from the Mac’s terminal.
      </p>
    )
  return (
    <>
      <p className="max-w-measure type-body wrap-break-word">
        On, at <span className="type-data">https://{host}</span>, with a password. {devices === 1 ? 'Only this device is signed in.' : `${devices} devices are signed in.`} Each one is asked again after 30 days. Text you have not saved in Capture stays on the device after signing out.
      </p>
      <p role="alert" className="mt-2 type-body text-terracotta">
        {error}
      </p>
      <div className="mt-2 flex flex-wrap gap-4">
        <Button variant="secondary" aria-disabled={busy} onClick={() => void signOut(false)}>
          Sign out here
        </Button>
        <Button variant="secondary" aria-disabled={busy} onClick={() => void signOut(true)}>
          Sign out everywhere
        </Button>
      </div>
    </>
  )
}
