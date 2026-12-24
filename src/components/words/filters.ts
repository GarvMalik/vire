/** The filters of the long lists (REQ-027), in words and applied to chapters. The items are filtered by the database. Pure. */
import type { Region, Rudeness, Tier } from '~/lib/shared/content'
import { DAY_MS, studyDayOf } from '~/lib/shared/day'
import { NO_FILTERS, type CollectionSummary, type Filters } from '~/lib/shared/library'

/** How many of the drop-downs are set to something. */
export const filterCount = (filters: Filters): number => (Object.keys(NO_FILTERS) as (keyof Filters)[]).filter((name) => filters[name] !== NO_FILTERS[name]).length
export const isFiltered = (filters: Filters): boolean => filterCount(filters) > 0

type Standing = Pick<CollectionSummary, 'started' | 'settled' | 'total' | 'seenAt'>

export function progressOf({ started, settled, total, seenAt }: Standing): NonNullable<Filters['progress']> {
  if (total > 0 && settled === total) return 'settled'
  return started || seenAt !== null ? 'learning' : 'new'
}

export const REGION_NAMES: Record<Region, string> = { british: 'British', american: 'American', australian: 'Australian', global: 'Everywhere' }
export const TIER_NAMES: Record<Tier, string> = { 1: 'Very common', 2: 'Common', 3: 'Rare' }
export const RUDENESS_NAMES: Record<Rudeness, string> = { none: 'Not rude', mild: 'Mildly rude', rude: 'Rude', offensive: 'Offensive, to know but not to say' }

/** The chapters that fit, by reading those that hold such an item, in the order asked for. Those never seen stay in the usual order, at the end. */
export function fitting<C extends Standing & Pick<CollectionSummary, 'cefr' | 'unread' | 'inDoubt'>>(chapters: readonly C[], { level, progress, order, reading }: Filters): C[] {
  const fit = chapters.filter(
    (c) => (level === null || c.cefr?.startsWith(level)) && (progress === null || progressOf(c) === progress) && (reading === null || (reading === 'unread' ? c.unread : c.inDoubt) > 0),
  )
  return order === 'seen' ? fit.sort((a, b) => (b.seenAt ?? 0) - (a.seenAt ?? 0)) : fit
}

/** `seen 3 days ago`, in study days, so that a late evening is still the same day. */
export function seenWords(seenAt: number | null, now: number): string {
  if (seenAt === null) return 'not seen yet'
  // Both are midnights in UTC, so clock changes do not matter.
  const days = Math.round((Date.parse(studyDayOf(now)) - Date.parse(studyDayOf(seenAt))) / DAY_MS)
  if (days <= 0) return 'seen today'
  if (days === 1) return 'seen yesterday'
  if (days < 14) return `seen ${days} days ago`
  if (days < 60) return `seen ${Math.floor(days / 7)} weeks ago`
  return days < 730 ? `seen ${Math.floor(days / 30)} months ago` : `seen ${Math.floor(days / 365)} years ago`
}
