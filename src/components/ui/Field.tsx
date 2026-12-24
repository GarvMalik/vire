import { ChevronDown, Search, X } from 'lucide-react'
import { useId, useRef, type ComponentPropsWithRef } from 'react'

export const CONTROL = 'w-full rounded-sm border border-control bg-elevated px-3 py-2 type-body'

/** A field that has reached its limit takes nothing more, so it says why. */
function Full({ value, maxLength }: { value: unknown; maxLength: number | undefined }) {
  if (typeof value !== 'string' || maxLength === undefined || value.length < maxLength) return null
  return (
    <p role="alert" className="mt-1 type-data text-ink">
      This field is full. It holds {maxLength.toLocaleString('en-GB')} characters.
    </p>
  )
}

type Common = { label: string; help?: string | undefined; className?: string }

/** A field with its label above and its help below (DESIGN.md 5). */
export function TextField({
  label,
  help,
  className = '',
  onClear,
  ref,
  ...rest
}: Common & ComponentPropsWithRef<'input'> & { onClear?: () => void }) {
  const id = useId()
  const localRef = useRef<HTMLInputElement>(null)
  const showClear = rest.type === 'search' && Boolean(onClear) && typeof rest.value === 'string' && rest.value.length > 0
  const assignRef = (node: HTMLInputElement | null) => {
    localRef.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref) ref.current = node
  }
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block type-ui">
        {label}
      </label>
      <span className="relative block">
        {rest.type === 'search' && <Search size={18} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 my-auto text-ink-muted" />}
        <input
          ref={assignRef}
          id={id}
          autoComplete="off"
          className={`${CONTROL} min-h-target ${rest.type === 'search' ? 'pl-10' : ''} ${showClear ? 'pr-12' : ''}`}
          aria-describedby={help ? `${id}-help` : undefined}
          {...rest}
        />
        {showClear && (
          <button
            type="button"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => {
              onClear?.()
              localRef.current?.focus()
            }}
            className="absolute inset-y-0 right-0 flex min-h-target min-w-target items-center justify-center rounded-sm text-ink-muted pointer-fine:hover:text-ink"
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
      </span>
      {help && (
        <p id={`${id}-help`} className="mt-1 type-data text-ink-muted">
          {help}
        </p>
      )}
      <Full value={rest.value} maxLength={rest.maxLength} />
    </div>
  )
}

/** A drop-down with our own arrow: the browser's is tiny and sits against the edge. The caller labels it. `className` is for the width. */
export function Select({ className = 'w-full', children, ...rest }: ComponentPropsWithRef<'select'>) {
  return (
    <span className={`relative inline-block ${className}`}>
      <select className={`${CONTROL} min-h-target appearance-none pr-8`} {...rest}>
        {children}
      </select>
      <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 my-auto" />
    </span>
  )
}

export function TextArea({ label, help, className = '', ...rest }: Common & ComponentPropsWithRef<'textarea'>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block type-ui">
        {label}
      </label>
      <textarea id={id} rows={2} className={CONTROL} aria-describedby={help ? `${id}-help` : undefined} {...rest} />
      {help && (
        <p id={`${id}-help`} className="mt-1 type-data text-ink-muted">
          {help}
        </p>
      )}
      <Full value={rest.value} maxLength={rest.maxLength} />
    </div>
  )
}

export function Check({ label, help, className = '', ...rest }: Common & ComponentPropsWithRef<'input'>) {
  const id = useId()
  return (
    <div className={className}>
      <label className="flex min-h-target items-center gap-3 type-ui">
        <input type="checkbox" className="size-5 shrink-0 accent-fjord" aria-describedby={help ? `${id}-help` : undefined} {...rest} />
        {label}
      </label>
      {help && (
        <p id={`${id}-help`} className="type-data text-ink-muted">
          {help}
        </p>
      )}
    </div>
  )
}
