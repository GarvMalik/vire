import { Domain, DOMAIN_TITLES } from '~/lib/shared/content'
import type { CollectionSummary } from '~/lib/shared/library'

/** Chapters under their domains, in the order of the curriculum; a chapter without one comes last. */
export function byDomain(all: CollectionSummary[]): { title: string; chapters: CollectionSummary[] }[] {
  const chapters = all.filter((c) => c.kind === 'chapter' && c.track === 'fi')
  const groups = Domain.options.map((d) => ({ title: DOMAIN_TITLES[d], chapters: chapters.filter((c) => c.domain === d) }))
  groups.push({ title: 'Other chapters', chapters: chapters.filter((c) => c.domain === null) })
  return groups.filter((g) => g.chapters.length > 0)
}

/**
 * The supplied chapter to look at next: the easiest that has not been opened, in the order of the
 * course. A suggestion only, since every chapter is always open. Null when all have been started.
 */
export function nextChapter(all: readonly CollectionSummary[]): CollectionSummary | null {
  const fresh = byDomain([...all]).flatMap((g) => g.chapters).filter((c) => c.key !== null && !c.started && c.seenAt === null && c.cefr !== null)
  return fresh.reduce<CollectionSummary | null>((best, c) => (best === null || (c.cefr ?? '') < (best.cefr ?? '') ? c : best), null)
}

export const settledWords = ({ settled, total }: Pick<CollectionSummary, 'settled' | 'total'>) => `${settled} of ${total} settled`
