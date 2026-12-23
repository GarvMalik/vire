import { useId, type ComponentPropsWithRef } from 'react'

export const CONTROL = 'w-full rounded-sm border border-control bg-elevated px-3 py-2 type-body'

type Common = { label: string; help?: string | undefined; className?: string }

/** A field with its label above and its help below (DESIGN.md 5). */
export function TextField({ label, help, className = '', ...rest }: Common & ComponentPropsWithRef<'input'>) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block type-ui">
        {label}
      </label>
      <input id={id} autoComplete="off" className={`${CONTROL} min-h-target`} aria-describedby={help ? `${id}-help` : undefined} {...rest} />
      {help && (
        <p id={`${id}-help`} className="mt-1 type-data text-ink-muted">
          {help}
        </p>
      )}
    </div>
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
