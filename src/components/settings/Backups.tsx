import { useState } from 'react'
import type { BackupView } from '~/lib/shared/transfer'
import { call, LONG_TIMEOUT_MS } from '../call'
import { plural } from '../memory/figures'
import { transferApi } from '../transfer-client'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Failed } from '../ui/Failed'
import { Skeleton } from '../ui/Loading'
import { useLoad } from '../useLoad'
import { backupKind, newerWords, restoreLabel, when } from './words'

const FIRST = 8

/** REQ-020. `version` changes when something else has made a copy. */
export function Backups({ version }: { version: number }) {
  const { state, retry, set } = useLoad(`backups ${version}`, () => transferApi.listBackups())
  const [all, setAll] = useState(false)
  const [working, setWorking] = useState('')
  const [said, setSaid] = useState({ error: '', done: '' })
  const [asked, setAsked] = useState<{ backup: BackupView; newer: number } | null>(null)

  const make = async () => {
    if (working) return
    setSaid({ error: '', done: '' })
    setWorking('Making a backup.')
    const answer = await call(() => transferApi.makeBackup(), { timeoutMs: LONG_TIMEOUT_MS })
    setWorking('')
    if (!answer.ok) return setSaid({ error: answer.error.message, done: '' })
    set(answer.data)
    setSaid({ error: '', done: 'Backup made.' })
  }

  const ask = async (backup: BackupView) => {
    if (working) return
    setSaid({ error: '', done: '' })
    setWorking('Counting the reviews that are newer than this copy.')
    const answer = await call(() => transferApi.previewRestore({ data: { name: backup.name } }), { timeoutMs: LONG_TIMEOUT_MS })
    setWorking('')
    if (!answer.ok) return setSaid({ error: answer.error.message, done: '' })
    setAsked({ backup, newer: answer.data.newer })
  }

  return (
    <div className="max-w-measure">
      <Button variant="secondary" aria-disabled={working !== ''} onClick={() => void make()}>
        Make a backup now
      </Button>
      <p role="status" className="mt-2 type-data text-ink-muted">
        {working || said.done}
      </p>
      <p role="alert" className="type-body text-terracotta">
        {said.error}
      </p>
      {state.status === 'loading' && <Skeleton />}
      {state.status === 'error' && <Failed message={state.message} onRetry={retry} />}
      {state.status === 'ready' && state.data.length === 0 && <p className="type-body text-ink-muted">There are no backups yet.</p>}
      {state.status === 'ready' && state.data.length > 0 && (
        <>
          <ul aria-label="Backups" className="border-t border-border-strong">
            {(all ? state.data : state.data.slice(0, FIRST)).map((b) => (
              <li key={b.name} className="flex flex-col items-start gap-3 border-b border-border py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <span className="min-w-0">
                  <span className="block type-body">{when(b.createdAt)}</span>
                  <span className="block type-data text-ink-muted">
                    {backupKind(b)}, {plural(b.reviews, 'review')}
                  </span>
                </span>
                <Button variant="secondary" className="shrink-0" onClick={() => void ask(b)}>
                  Restore<span className="sr-only"> the copy of {when(b.createdAt)}, {backupKind(b)}</span>
                </Button>
              </li>
            ))}
          </ul>
          {state.data.length > FIRST && (
            <Button className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${state.data.length}`}
            </Button>
          )}
        </>
      )}
      {asked && <Confirm backup={asked.backup} counted={asked.newer} onClose={() => setAsked(null)} />}
    </div>
  )
}

function Confirm({ backup, counted, onClose }: { backup: BackupView; counted: number; onClose: () => void }) {
  const [newer, setNewer] = useState(counted)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const restore = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    const answer = await call(() => transferApi.restoreBackup({ data: { name: backup.name, newer } }), { timeoutMs: LONG_TIMEOUT_MS })
    // Everything on screen came from the database that has just been replaced.
    if (answer.ok) return window.location.reload()
    setError(answer.error.message)
    // The number may have changed, and the one that is confirmed must be the one that is shown.
    const again = await call(() => transferApi.previewRestore({ data: { name: backup.name } }), { timeoutMs: LONG_TIMEOUT_MS })
    if (again.ok) setNewer(again.data.newer)
    setBusy(false)
  }

  return (
    <Dialog title="Restore a backup" onClose={() => !busy && onClose()}>
      <p className="type-body">
        The copy of {when(backup.createdAt)} holds {plural(backup.reviews, 'review')}.
      </p>
      <p className="mt-2 type-reading">{newerWords(newer)}</p>
      <p className="mt-2 type-body">A backup of the present state is made first. Then the app starts again.</p>
      <p role="status" className="mt-2 type-body">
        {busy ? 'Restoring. Keep this window open.' : ''}
      </p>
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-3">
        <Button variant="secondary" data-first-focus onClick={() => !busy && onClose()} aria-disabled={busy}>
          Cancel
        </Button>
        <Button variant="secondary" aria-disabled={busy} onClick={() => void restore()}>
          {restoreLabel(newer)}
        </Button>
      </div>
    </Dialog>
  )
}
