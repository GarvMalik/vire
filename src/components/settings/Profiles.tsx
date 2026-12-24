/** Multi-profile switcher, blank profile creator, and Tier 1-3 reset/delete flows (REQ-6301..6309). */
import { useState, type FormEvent } from 'react'
import type { ProfileSummary } from '~/lib/shared/profiles'
import { call, LONG_TIMEOUT_MS } from '../call'
import { profilesApi } from '../profiles-client'
import { useRecovery } from '../shell/RecoveryBanner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Failed } from '../ui/Failed'
import { Check, TextField } from '../ui/Field'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'

export function Profiles({ onChanged, showResets = true }: { onChanged?: () => void; showResets?: boolean }) {
  const recovery = useRecovery()
  const { state, retry } = useLoad('profiles', () => profilesApi.listProfiles())
  const [name, setName] = useState('')
  const [blank, setBlank] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [dialog, setDialog] = useState<null | { kind: 'memory-reset' } | { kind: 'clean-seed' } | { kind: 'delete'; profile: ProfileSummary }>(null)

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (busy || recovery.active) return
    const trimmed = name.trim()
    if (!trimmed) return setError('Enter a profile name.')
    setBusy('Creating profile.')
    setError('')
    setNotice('')
    const result = await call(() => profilesApi.createProfile({ data: { name: trimmed, seeded: !blank } }), { timeoutMs: LONG_TIMEOUT_MS })
    setBusy('')
    if (!result.ok) return setError(result.error.message)
    setName('')
    setBlank(false)
    setNotice(`Created profile ${result.data.name} (${result.data.seeded ? 'seeded' : 'blank'}).`)
    retry()
    onChanged?.()
  }

  const switchTo = async (profileId: string) => {
    if (busy || recovery.active) return
    setBusy('Switching profile.')
    setError('')
    setNotice('')
    const result = await call(() => profilesApi.switchProfile({ data: { profileId } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (result.ok) return window.location.reload()
    setBusy('')
    setError(result.error.message)
  }

  return (
    <div className="max-w-measure">
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && (
        <>
          <ul aria-label="Profiles" className="border-t border-border-strong">
            {state.data.profiles.map((p) => (
              <li
                key={p.id}
                className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
              >
                <span className="min-w-0">
                  <span className="block type-ui">
                    {p.name} {p.active && <span className="type-data text-ink-muted">(active)</span>}
                  </span>
                  <span className="block type-data text-ink-muted">
                    {p.id}, gen-{String(p.generation).padStart(4, '0')}, {p.seeded ? 'seeded' : 'blank'}
                  </span>
                </span>
                <span className="flex flex-wrap gap-3 shrink-0">
                  {!p.active && (
                    <Button variant="secondary" aria-disabled={busy !== '' || recovery.active} onClick={() => void switchTo(p.id)}>
                      Switch
                    </Button>
                  )}
                  {!p.active && p.id !== 'default' && (
                    <Button aria-disabled={busy !== '' || recovery.active} onClick={() => setDialog({ kind: 'delete', profile: p })}>
                      Delete
                    </Button>
                  )}
                </span>
              </li>
            ))}
          </ul>

          <form onSubmit={(e) => void create(e)} noValidate className={`mt-6 flex flex-col gap-4 ${showResets ? 'border-b border-border pb-6' : ''}`}>
            <h3 className="type-ui">Create profile</h3>
            <TextField label="Profile name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            <Check
              label="Start blank (no pre-seeded course cards)"
              help="Creates an empty profile with migrations applied and zero supplied cards."
              checked={blank}
              onChange={(e) => setBlank(e.target.checked)}
            />
            <div>
              <Button type="submit" variant="secondary" aria-disabled={busy !== '' || recovery.active}>
                Create profile
              </Button>
            </div>
          </form>

          {showResets && (
            <div className="mt-6 flex flex-col gap-3">
              <h3 className="type-ui">Study resets</h3>
              <p className="type-body text-ink-muted">
                Every reset takes a verified safety snapshot first so you can inspect or restore your earlier state at any time.
              </p>
              <div className="flex flex-wrap gap-4">
                <Button variant="secondary" aria-disabled={busy !== '' || recovery.active} onClick={() => setDialog({ kind: 'memory-reset' })}>
                  Memory-Only Reset
                </Button>
                <Button variant="secondary" aria-disabled={busy !== '' || recovery.active} onClick={() => setDialog({ kind: 'clean-seed' })}>
                  Reset to Clean Seed
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <p role="status" className="mt-3 type-data text-ink-muted">
        {busy || notice}
      </p>
      <p role="alert" className="mt-1 type-body text-terracotta">
        {error}
      </p>

      {dialog?.kind === 'memory-reset' && (
        <MemoryResetDialog
          onDone={(msg) => {
            setDialog(null)
            setNotice(msg)
            onChanged?.()
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'clean-seed' && (
        <CleanSeedDialog
          onDone={() => window.location.reload()}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteProfileDialog
          profile={dialog.profile}
          onDone={(deleted) => {
            setDialog(null)
            setNotice(`Deleted profile ${deleted}.`)
            retry()
            onChanged?.()
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

function MemoryResetDialog({ onDone, onClose }: { onDone: (msg: string) => void; onClose: () => void }) {
  const [keepSuspended, setKeepSuspended] = useState(true)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    if (busy || typed.trim() !== 'RESET') return
    setBusy(true)
    setError('')
    const result = await call(() => profilesApi.memoryReset({ data: { keepSuspended, confirmText: 'RESET' } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (!result.ok) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    onDone(`Started Epoch ${result.data.epochId} (${result.data.cardsReset} cards reset; ${result.data.logsPreserved} historical logs preserved; safety snapshot ${result.data.snapshot.id}).`)
  }

  return (
    <Dialog title="Memory-Only Reset" onClose={() => !busy && onClose()}>
      <p className="type-body">
        All chapters, packs, custom notes, and historical review logs stay intact. Cards start fresh in a new study epoch with default FSRS-7 weights.
      </p>
      <p className="mt-2 type-body text-ink-muted">
        A verified safety snapshot is captured automatically before resetting.
      </p>
      <div className="mt-4">
        <Check label="Keep suspended cards suspended" checked={keepSuspended} onChange={(e) => setKeepSuspended(e.target.checked)} />
      </div>
      <div className="mt-4">
        <TextField label="Type RESET to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <p role="alert" className="mt-2 type-body text-terracotta">
        {error}
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button variant="secondary" onClick={() => !busy && onClose()} aria-disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" aria-disabled={busy || typed.trim() !== 'RESET'} onClick={() => void run()}>
          {busy ? 'Resetting...' : 'Start new epoch'}
        </Button>
      </div>
    </Dialog>
  )
}

function CleanSeedDialog({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    if (busy || typed.trim() !== 'RESET') return
    setBusy(true)
    setError('')
    const result = await call(() => profilesApi.cleanSeedReset({ data: { confirmText: 'RESET' } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (!result.ok) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    onDone()
  }

  return (
    <Dialog title="Reset to Clean Seed" onClose={() => !busy && onClose()}>
      <p className="type-body">
        Rebuilds the active profile from the supplied curriculum on a fresh database generation. Custom notes, decks, and review history move into a verified safety snapshot first.
      </p>
      <div className="mt-4">
        <TextField label="Type RESET to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <p role="alert" className="mt-2 type-body text-terracotta">
        {error}
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button variant="secondary" onClick={() => !busy && onClose()} aria-disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" aria-disabled={busy || typed.trim() !== 'RESET'} onClick={() => void run()}>
          {busy ? 'Rebuilding...' : 'Reset to Clean Seed'}
        </Button>
      </div>
    </Dialog>
  )
}

function DeleteProfileDialog({
  profile,
  onDone,
  onClose,
}: {
  profile: ProfileSummary
  onDone: (id: string) => void
  onClose: () => void
}) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    if (busy || typed.trim() !== profile.id) return
    setBusy(true)
    setError('')
    const result = await call(() => profilesApi.deleteProfile({ data: { profileId: profile.id, confirmSlug: typed.trim() } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (!result.ok) {
      setError(result.error.message)
      setBusy(false)
      return
    }
    onDone(result.data.deleted)
  }

  return (
    <Dialog title={`Delete profile ${profile.name}`} onClose={() => !busy && onClose()}>
      <p className="type-body">
        This deletes the profile <span className="type-data">{profile.id}</span> with all its snapshots, the pinned ones too. It cannot be undone here. Only its daily backups stay, in the backups folder on this Mac. To keep a copy you can import, switch to the profile first and export it.
      </p>
      <div className="mt-4">
        <TextField label={`Type ${profile.id} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <p role="alert" className="mt-2 type-body text-terracotta">
        {error}
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button variant="secondary" onClick={() => !busy && onClose()} aria-disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" aria-disabled={busy || typed.trim() !== profile.id} onClick={() => void run()}>
          {busy ? 'Deleting...' : 'Delete profile'}
        </Button>
      </div>
    </Dialog>
  )
}

/** Standalone Tier 1-2 study reset controls for the collapsed "Reset options" disclosure (R8.3.1). */
export function ResetOptions({ onChanged }: { onChanged?: () => void }) {
  const recovery = useRecovery()
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<null | { kind: 'memory-reset' } | { kind: 'clean-seed' }>(null)

  return (
    <div className="max-w-measure">
      <p className="type-body text-ink-muted">
        Every reset takes a verified safety snapshot first so you can inspect or restore your earlier state at any time.
      </p>
      <div className="mt-4 flex flex-wrap gap-4">
        <Button variant="secondary" aria-disabled={recovery.active} onClick={() => setDialog({ kind: 'memory-reset' })}>
          Memory-Only Reset
        </Button>
        <Button variant="secondary" aria-disabled={recovery.active} onClick={() => setDialog({ kind: 'clean-seed' })}>
          Reset to Clean Seed
        </Button>
      </div>
      <p role="status" className="mt-3 type-data text-ink-muted">
        {notice}
      </p>
      {dialog?.kind === 'memory-reset' && (
        <MemoryResetDialog
          onDone={(msg) => {
            setDialog(null)
            setNotice(msg)
            onChanged?.()
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'clean-seed' && (
        <CleanSeedDialog onDone={() => window.location.reload()} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}
