import { ChevronDown } from 'lucide-react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { Region } from '~/lib/shared/content'
import { LEVELS, NO_FILTERS, RUDENESS, type Filters } from '~/lib/shared/library'
import { Button } from '../ui/Button'
import { Select } from '../ui/Field'
import { filterCount, REGION_NAMES, TIER_NAMES } from './filters'

type Words = { fresh: string; usual: string }

/**
 * Filter bar above long lists (DESIGN.md 4.4, R8.3.2).
 * - Mobile (< 640px): collapsed behind "Filters" button.
 * - Desktop on Finnish: 4 selects (Level, Progress, Order, Reading).
 * - Desktop on Decks (english): 4 primary selects (Level, Progress, Order, Region) plus a
 *   "More filters" disclosure for Rudeness, How common, and Reading.
 */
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
  /** Adds Region in primary row and folds Rudeness, How common, Reading into "More filters" (R8.3.2). */
  english?: boolean
  children?: ReactNode
}) {
  const group = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const secondaryCount = Number(value.rudeness !== null) + Number(value.tier !== null) + Number(value.reading !== null)
  const [moreOpen, setMoreOpen] = useState(() => secondaryCount > 0)
  const id = useId()
  const moreId = useId()
  const chosen = filterCount(value)
  const showMore = moreOpen || secondaryCount > 0

  const clear = () => {
    onChange(NO_FILTERS)
    setMoreOpen(false)
    // The button goes away, and focus must not go with it. A closed drop-down cannot take it.
    const next = [...(group.current?.querySelectorAll<HTMLElement>('select, button[aria-expanded]') ?? [])].find((e) => e.offsetParent !== null)
    next?.focus()
  }

  return (
    <div ref={group} role="group" aria-label="Filters" className="flex flex-wrap items-center gap-x-6">
      <Button className="sm:hidden" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        {chosen === 0 ? 'Filters' : `Filters, ${chosen} on`}
        <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className={open ? 'rotate-180' : ''} />
      </Button>
      <div id={id} className={`${open ? 'block' : 'hidden'} my-3 w-full sm:my-0 sm:block`}>
        <div className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2 sm:gap-x-4 lg:grid-cols-4">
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
            <option value="seen">Recently seen</option>
          </Choice>
          {english ? (
            <Choice label="Region" value={value.region ?? ''} onChange={(v) => onChange({ ...value, region: Region.options.find((r) => r === v) ?? null })}>
              <option value="">Any</option>
              {Region.options.map((region) => (
                <option key={region} value={region}>
                  {REGION_NAMES[region]}
                </option>
              ))}
            </Choice>
          ) : (
            <Choice label="Reading" value={value.reading ?? ''} onChange={(v) => onChange({ ...value, reading: v === 'unread' || v === 'doubt' ? v : null })}>
              <option value="">Any</option>
              <option value="unread">Not read yet</option>
              <option value="doubt">In doubt</option>
            </Choice>
          )}
        </div>

        {english && (
          <div className="mt-3">
            <Button aria-expanded={showMore} aria-controls={moreId} onClick={() => setMoreOpen((v) => !v)}>
              {secondaryCount > 0 ? `More filters (${secondaryCount})` : 'More filters'}
              <ChevronDown size={18} strokeWidth={1.5} aria-hidden="true" className={showMore ? 'rotate-180' : ''} />
            </Button>
            {showMore && (
              <div id={moreId} className="mt-3 grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-3 sm:gap-x-4">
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
                <Choice label="Reading" value={value.reading ?? ''} onChange={(v) => onChange({ ...value, reading: v === 'unread' || v === 'doubt' ? v : null })}>
                  <option value="">Any</option>
                  <option value="unread">Not read yet</option>
                  <option value="doubt">In doubt</option>
                </Choice>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex min-h-target flex-wrap items-center gap-x-6 sm:my-3 sm:w-full">
        {children}
        {chosen > 0 && <Button onClick={clear}>Show all</Button>}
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
