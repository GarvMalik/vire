/**
 * WAI-ARIA underline tabs (R8.3.1, R8.3.2, DESIGN.md / ADR D28).
 * Hairline bottom border, 2px fjord active indicator, >= 44px touch targets, arrow-key navigation.
 */
import { useRef, type KeyboardEvent } from 'react'

export type TabItem<T extends string> = {
  id: T
  label: string
  count?: number
}

export function Tabs<T extends string>({
  label,
  items,
  active,
  onChange,
  panelId,
  className = '',
}: {
  label: string
  items: readonly TabItem<T>[]
  active: T
  onChange: (id: T) => void
  panelId: (id: T) => string
  className?: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    let next = -1
    if (event.key === 'ArrowRight') next = (index + 1) % items.length
    else if (event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = items.length - 1
    if (next < 0) return
    event.preventDefault()
    const item = items[next]
    if (!item) return
    onChange(item.id)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      className={`flex flex-wrap gap-x-6 border-b border-border-strong ${className}`.trim()}
    >
      {items.map((item, index) => {
        const selected = item.id === active
        return (
          <button
            key={item.id}
            ref={(el) => {
              refs.current[index] = el
            }}
            id={`tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId(item.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={`-mb-px inline-flex min-h-target items-center gap-2 border-b-2 py-2 type-ui whitespace-nowrap ${
              selected ? 'border-fjord text-ink' : 'border-transparent text-ink-muted pointer-fine:hover:text-ink'
            }`}
          >
            <span>{item.label}</span>
            {item.count !== undefined && <span className="type-data text-ink-subtle">{item.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
