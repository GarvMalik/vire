import { useId, useRef, type ReactNode } from 'react'
import { Region } from '~/lib/shared/content'
import { LEVELS, NO_FILTERS, RUDENESS, type Filters } from '~/lib/shared/library'
import { Button } from '../ui/Button'
import { Select } from '../ui/Field'
import { isFiltered, REGION_NAMES, TIER_NAMES } from './filters'

type Words = { fresh: string; usual: string }

/** Level, progress and order above a long list, and below them how much fits (DESIGN.md 4.4). */
export function FilterBar({
  value,
  onChange,
  words,
  english = false,
  children,
}: {
  value: Filters
  onChange: (value: Filters) => void
  words: Words
  /** Adds region, rudeness and how common (R7.1.5). */
  english?: boolean
  children?: ReactNode
}) {
  const group = useRef<HTMLDivElement>(null)
  const clear = () => {
    onChange(NO_FILTERS)
    // The button goes away, and focus must not go with it.
    group.current?.querySelector('select')?.focus()
  }
  return (
    <div ref={group} role="group" aria-label="Filters">
      <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-3 sm:gap-x-4">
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
        <Choice label="Order" value={value.order} onChange={(v) => onChange({ ...value, order: v === 'seen' ? v : 'usual' })}>
          <option value="usual">{words.usual}</option>
          <option value="seen">Recently seen first</option>
        </Choice>
        {english && (
          <>
            <Choice label="Region" value={value.region ?? ''} onChange={(v) => onChange({ ...value, region: Region.options.find((r) => r === v) ?? null })}>
              <option value="">Any</option>
              {Region.options.map((region) => (
                <option key={region} value={region}>
                  {REGION_NAMES[region]}
                </option>
              ))}
            </Choice>
            <Choice label="Rudeness" value={value.rudeness ?? ''} onChange={(v) => onChange({ ...value, rudeness: RUDENESS.find((r) => r === v) ?? null })}>
              <option value="">Any</option>
              <option value="safe">Safe at work</option>
              <option value="mild">Mildly rude</option>
              <option value="rude">Rude</option>
            </Choice>
            <Choice label="How common" value={String(value.tier ?? '')} onChange={(v) => onChange({ ...value, tier: v === '1' ? 1 : v === '2' ? 2 : v === '3' ? 3 : null })}>
              <option value="">Any</option>
              <option value="1">{TIER_NAMES[1]}</option>
              <option value="2">{TIER_NAMES[2]}</option>
              <option value="3">{TIER_NAMES[3]}</option>
            </Choice>
          </>
        )}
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
