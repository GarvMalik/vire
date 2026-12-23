import { useState } from 'react'
import { call } from './call'
import { memoryApi } from './memory-client'
import { Button } from './ui/Button'

/** Puts a suspended card back among the reviews, with the schedule it had (REQ-008). `name` says which card, for a screen reader, and `lang` is its language. */
export function BringBack({ cardId, name, lang, onDone }: { cardId: string; name: string; lang?: 'fi' | 'en'; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run() {
    if (busy) return
    setBusy(true)
    setError('')
    const result = await call(() => memoryApi.setSuspended({ data: { cardId, suspended: false } }))
    setBusy(false)
    if (result.ok) onDone()
    else setError(result.error.message)
  }
  return (
    <>
      <Button variant="secondary" aria-disabled={busy} onClick={() => void run()}>
        Bring back
        <span lang={lang} className="sr-only">
          {' '}
          {name}
        </span>
      </Button>
      <p role="alert" className="type-body text-terracotta">
        {error}
      </p>
    </>
  )
}
