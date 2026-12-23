import { useCallback, useEffect, useRef, useState } from 'react'
import type { Result } from '~/lib/shared/result'
import { call } from './call'

export type Load<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T }

/** What the lists last showed, so that going back to one finds it whole and at the same place. In memory only, and never filled on the server. */
const kept = new Map<string, unknown>()

/**
 * A local read for a page. While it is read again, what is on screen stays, so that paging and
 * searching do not flicker. `key` names what is being read. With `keep`, a page that is opened again
 * starts with what it last showed, and `key` must then be its own in the whole app.
 */
export function useLoad<T>(key: string, request: () => Promise<Result<T>>, keep = false) {
  const [state, setState] = useState<Load<T>>(() => (keep && kept.has(key) ? { status: 'ready', data: kept.get(key) as T } : { status: 'loading' }))
  const [attempt, setAttempt] = useState(0)
  const latest = useRef(request)
  useEffect(() => {
    latest.current = request
  })

  useEffect(() => {
    let current = true
    void call(() => latest.current()).then((result) => {
      if (!current) return
      if (keep && result.ok) {
        kept.delete(key)
        kept.set(key, result.data)
        for (const old of kept.keys()) if (kept.size > 20) kept.delete(old)
      }
      setState(result.ok ? { status: 'ready', data: result.data } : { status: 'error', message: result.error.message })
    })
    return () => {
      current = false
    }
  }, [key, attempt, keep])

  return {
    state,
    reload: useCallback(() => setAttempt((n) => n + 1), []),
    retry: useCallback(() => {
      setState({ status: 'loading' })
      setAttempt((n) => n + 1)
    }, []),
    /** Puts in what a write returned, without reading again. */
    set: useCallback((data: T) => setState({ status: 'ready', data }), []),
  }
}

/** For pages whose name is known only once they are read. */
export function useTitle(title: string | null) {
  useEffect(() => {
    if (title) document.title = `${title} · Vire`
  }, [title])
}
