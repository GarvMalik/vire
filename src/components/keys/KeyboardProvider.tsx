import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { commandFor, type FocusKind } from './keymap'
import { createLayers, type Handler, type Layers } from './layers'

const Context = createContext<Layers | null>(null)

const CONTROL = 'button, a[href], summary, input, [role="button"], [role="checkbox"], [role="radio"], [role="switch"]'
const NOT_TYPING = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'])

function focusKind(target: EventTarget | null): FocusKind {
  if (!(target instanceof HTMLElement)) return 'page'
  if (target.isContentEditable || target instanceof HTMLSelectElement) return 'text'
  if (target instanceof HTMLTextAreaElement) return target.dataset.answerField === 'fresh' ? 'fresh-answer' : 'text'
  if (target instanceof HTMLInputElement && !NOT_TYPING.has(target.type)) {
    return target.dataset.answerField === 'fresh' ? 'fresh-answer' : 'text'
  }
  return target.closest(CONTROL) ? 'control' : 'page'
}

export function KeyboardProvider({ singleKeys, children }: { singleKeys: boolean; children: ReactNode }) {
  const [layers] = useState(createLayers)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const command = commandFor(event, focusKind(event.target), singleKeys)
      if (command && layers.dispatch(command)) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [layers, singleKeys])

  return <Context.Provider value={layers}>{children}</Context.Provider>
}

/** Registers shortcuts for as long as the component is mounted. */
export function useShortcuts(handler: Handler, kind: 'listen' | 'open' = 'listen') {
  const layers = useContext(Context)
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  useEffect(() => layers?.[kind]((command) => latest.current(command)), [layers, kind])
}
