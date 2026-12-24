/** Persistent top banner and context when Read-Only Recovery Mode is active (REQ-6306, 6307, 6309). */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { RecoveryState } from '~/lib/shared/profiles'
import { call, LONG_TIMEOUT_MS } from '../call'
import { profilesApi } from '../profiles-client'
import { when } from '../settings/words'
import { BUTTON, Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { TextField } from '../ui/Field'

const EMPTY: RecoveryState = {
  active: false,
  sessionId: null,
  profileId: null,
  snapshotId: null,
  snapshotTimestamp: null,
  snapshotLabel: null,
  reason: null,
  liveCounts: null,
  previewCounts: null,
}

const RecoveryContext = createContext<RecoveryState>(EMPTY)
export const useRecovery = (): RecoveryState => useContext(RecoveryContext)

export function RecoveryProvider({ children }: { children: ReactNode }) {
  const [recovery, setRecovery] = useState<RecoveryState>(EMPTY)
  useEffect(() => {
    void call(() => profilesApi.getRecoveryState(), { quiet: true }).then((result) => {
      if (result.ok) setRecovery(result.data)
    })
  }, [])
  return <RecoveryContext.Provider value={recovery}>{children}</RecoveryContext.Provider>
}

export function RecoveryBanner() {
  const recovery = useRecovery()
  const [promoting, setPromoting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (!recovery.active) return null

  const exit = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    const result = await call(() => profilesApi.exitRecovery(), { timeoutMs: LONG_TIMEOUT_MS })
    if (result.ok) return window.location.reload()
    setError(result.error.message)
    setBusy(false)
  }

  return (
    <div role="region" aria-label="Recovery preview" className="border-b-2 border-ochre bg-surface px-5 py-3 text-ink lg:px-8">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <p className="type-ui">
            Read-Only Preview of {recovery.snapshotTimestamp ? when(recovery.snapshotTimestamp) : recovery.snapshotId}. Live profile untouched.
          </p>
          {recovery.snapshotLabel && <p className="type-data text-ink-muted">{recovery.snapshotLabel}</p>}
          {error && (
            <p role="alert" className="mt-1 type-body text-terracotta">
              {error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Button variant="secondary" aria-disabled={busy} onClick={() => void exit()}>
            Exit preview
          </Button>
          <a href="/api/export/json" download className={BUTTON.secondary}>
            Export
          </a>
          <Button variant="primary" aria-disabled={busy} onClick={() => setPromoting(true)}>
            Promote to Primary
          </Button>
        </div>
      </div>
      {promoting && <PromoteDialog recovery={recovery} onClose={() => setPromoting(false)} />}
    </div>
  )
}

function PromoteDialog({ recovery, onClose }: { recovery: RecoveryState; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const confirm = async () => {
    if (busy || typed.trim() !== 'PROMOTE') return
    setBusy(true)
    setError('')
    const result = await call(() => profilesApi.promoteSnapshot({ data: { confirmText: 'PROMOTE' } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (result.ok) return window.location.reload()
    setError(result.error.message)
    setBusy(false)
  }

  return (
    <Dialog title="Promote snapshot to Primary" onClose={() => !busy && onClose()}>
      <p className="type-body">
        Promoting replaces the active generation of profile <span className="type-data">{recovery.profileId}</span> with this snapshot.
      </p>
      {recovery.liveCounts && recovery.previewCounts && (
        <dl className="mt-3 grid grid-cols-2 gap-3 border-y border-border py-3 type-data">
          <div>
            <dt className="text-ink-muted">Live profile</dt>
            <dd>
              {recovery.liveCounts.notes} notes, {recovery.liveCounts.cards} cards, {recovery.liveCounts.reviewLogs} reviews
            </dd>
          </div>
          <div>
            <dt className="text-ink-muted">This snapshot</dt>
            <dd>
              {recovery.previewCounts.notes} notes, {recovery.previewCounts.cards} cards, {recovery.previewCounts.reviewLogs} reviews
            </dd>
          </div>
        </dl>
      )}
      <p className="mt-3 type-body">
        A verified safety snapshot of your current live profile is captured automatically before promotion. If that snapshot fails, nothing changes.
      </p>
      <div className="mt-4">
        <TextField label="Type PROMOTE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <p role="alert" className="mt-2 type-body text-terracotta">
        {error}
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button variant="secondary" onClick={() => !busy && onClose()} aria-disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" aria-disabled={busy || typed.trim() !== 'PROMOTE'} onClick={() => void confirm()}>
          {busy ? 'Promoting...' : 'Promote to Primary'}
        </Button>
      </div>
    </Dialog>
  )
}
