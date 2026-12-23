import { useId, useRef, type ReactNode } from 'react'
import { LEVELS, NO_FILTERS, type Filters } from '~/lib/shared/library'
import { Button } from '../ui/Button'
import { Select } from '../ui/Field'
import { isFiltered } from './filters'

type Words = { fresh: string; usual: string }

/** Level, progress and order above a long list, and below them how much fits (DESIGN.md 4.4). */
export function FilterBar({ value, onChange, words, children }: { value: Filters; onChange: (value: Filters) => void; words: Words; children?: ReactNode }) {
  const group = useRef<HTMLDivElement>(null)
  const clear = () => {
    onChange(NO_FILTERS)
    // The button goes away, and focus must not go with it.
    group.current?.querySelector('select')?.focus()
  }
  return (
    <div ref={group} role="group" aria-label="Filters">
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 sm:gap-x-4">
        <Choice label="Level" value={value.level ?? ''} onChange={(v) => onChange({ ...value, level: LEVELS.find((l) => l === v) ?? null })}>
          <option value="">All levels</option>
          {LEVELS.map((level) => (
            <option key={level}>{level}</option>
          ))}
        </Choice>
        <Choice label="Progress" value={value.progress ?? ''} onChange={(v) => onChange({ ...value, progress: v === 'new' || v === 'learning' || v === 'settled' ? v : null })}>
          <option value="">Any</option>
          <option value="new">{words.fresh}</option>
          <option value="learning">In progress</option>
          <option value="settled">Settled</option>
        </Choice>
        <Choice label="Order" className="col-span-2 sm:col-span-1" value={value.order} onChange={(v) => onChange({ ...value, order: v === 'seen' ? v : 'usual' })}>
          <option value="usual">{words.usual}</option>
          <option value="seen">Recently seen first</option>
        </Choice>
      </div>
      <div className="my-3 flex min-h-target flex-wrap items-center gap-x-6">
        {children}
        {isFiltered(value) && <Button onClick={clear}>Show all</Button>}
      </div>
    </div>
  )
}

function Choice({ label, value, onChange, className = '', children }: { label: string; value: string; onChange: (value: string) => void; className?: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block type-ui">
        {label}
      </label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </Select>
    </div>
  )
}
