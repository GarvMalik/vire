/** Verified VACUUM INTO snapshots and Read-Only Recovery Mode launcher (REQ-6303, 6306, 6308, 6309). */
import { useState } from 'react'
import type { SnapshotMeta } from '~/lib/shared/profiles'
import { call, LONG_TIMEOUT_MS } from '../call'
import { plural } from '../memory/figures'
import { profilesApi } from '../profiles-client'
import { useRecovery } from '../shell/RecoveryBanner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Failed } from '../ui/Failed'
import { TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { when } from './words'

const formatMb = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`

export function Snapshots({ version }: { version: number }) {
  const recovery = useRecovery()
  const { state, retry } = useLoad(`snapshots ${version}`, () => profilesApi.listSnapshots())
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<SnapshotMeta | null>(null)

  const capture = async (kind: 'manual' | 'pinned') => {
    if (busy || recovery.active) return
    setBusy('Capturing verified snapshot.')
    setError('')
    setNotice('')
    const result = await call(() => profilesApi.createSnapshot({ data: { class: kind, label: label.trim() || null } }), { timeoutMs: LONG_TIMEOUT_MS })
    setBusy('')
    if (!result.ok) return setError(result.error.message)
    setLabel('')
    setNotice(`Verified snapshot ${result.data.id} saved.`)
    retry()
  }

  const preview = async (snap: SnapshotMeta) => {
    if (busy || recovery.active) return
    setBusy('Opening read-only recovery preview.')
    setError('')
    const result = await call(() => profilesApi.enterRecovery({ data: { profileId: snap.profileId, snapshotId: snap.id } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (result.ok) return window.location.reload()
    setBusy('')
    setError(result.error.message)
  }

  const togglePin = async (snap: SnapshotMeta) => {
    if (busy || recovery.active) return
    setBusy('Updating snapshot.')
    setError('')
    const result = await call(() => profilesApi.pinSnapshot({ data: { profileId: snap.profileId, snapshotId: snap.id, pinned: snap.class !== 'pinned' } }))
    setBusy('')
    if (!result.ok) return setError(result.error.message)
    retry()
  }

  return (
    <div className="mb-8 max-w-measure border-b border-border pb-8">
      <h3 className="mb-3 type-ui">Verified snapshots</h3>
      <div className="flex flex-col gap-3">
        <TextField label="Snapshot label (optional)" value={label} onChange={(e) => setLabel(e.target.value)} autoComplete="off" />
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" aria-disabled={busy !== '' || recovery.active} onClick={() => void capture('manual')}>
            Capture snapshot
          </Button>
          <Button aria-disabled={busy !== '' || recovery.active} onClick={() => void capture('pinned')}>
            Capture pinned snapshot
          </Button>
        </div>
      </div>

      <p role="status" className="mt-2 type-data text-ink-muted">
        {busy || notice}
      </p>
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>

      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && (
        <>
          {state.data.diskWarning && (
            <p className="mt-3 border-l-2 border-ochre pl-3 type-body text-ink-muted">
              Verified snapshots currently use {formatMb(state.data.totalBytes)}. You can unpin or delete older archives below.
            </p>
          )}
          {state.data.snapshots.length === 0 ? (
            <p className="mt-3 type-body text-ink-muted">No verified snapshots for this profile yet.</p>
          ) : (
            <ul aria-label="Verified snapshots" className="mt-4 border-t border-border-strong">
              {state.data.snapshots.map((snap) => (
                <li
                  key={snap.id}
                  className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <span className="min-w-0">
                    <span className="block type-body">
                      {when(snap.timestamp)} {snap.label ? `(${snap.label})` : ''}
                    </span>
                    <span className="block type-data text-ink-muted">
                      {snap.class}, {snap.reason}, {plural(snap.rowCounts.reviewLogs, 'review')}, {formatMb(snap.bytes)}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-3 shrink-0">
                    <Button variant="secondary" aria-disabled={busy !== '' || recovery.active} onClick={() => void preview(snap)}>
                      Preview
                    </Button>
                    <Button aria-disabled={busy !== '' || recovery.active} onClick={() => void togglePin(snap)}>
                      {snap.class === 'pinned' ? 'Unpin' : 'Pin'}
                    </Button>
                    <Button aria-disabled={busy !== '' || recovery.active} onClick={() => setDeleting(snap)}>
                      Delete
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {deleting && (
        <DeleteSnapshotDialog
          snapshot={deleting}
          onDone={() => {
            setDeleting(null)
            setNotice(`Deleted snapshot ${deleting.id}.`)
            retry()
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </div>
  )
}

function DeleteSnapshotDialog({ snapshot, onDone, onClose }: { snapshot: SnapshotMeta; onDone: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    if (busy || typed.trim() !== snapshot.id) return
    setBusy(true)
    setError('')
    const result = await call(() =>
      profilesApi.deleteSnapshot({ data: { profileId: snapshot.profileId, snapshotId: snapshot.id, confirmId: typed.trim() } }),
    )
    if (!result.ok) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    onDone()
  }

  return (
    <Dialog title="Delete snapshot" onClose={() => !busy && onClose()}>
      <p className="type-body">
        Permanently delete immutable archive <span className="type-data">{snapshot.id}</span>?
      </p>
      <div className="mt-4">
        <TextField label={`Type ${snapshot.id} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <p role="alert" className="mt-2 type-body text-terracotta">
        {error}
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button variant="secondary" onClick={() => !busy && onClose()} aria-disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" aria-disabled={busy || typed.trim() !== snapshot.id} onClick={() => void run()}>
          {busy ? 'Deleting...' : 'Delete snapshot'}
        </Button>
      </div>
    </Dialog>
  )
}
