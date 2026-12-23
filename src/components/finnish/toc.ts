import { Domain, DOMAIN_TITLES } from '~/lib/shared/content'
import type { CollectionSummary } from '~/lib/shared/library'

/** Chapters under their domains, in the order of the curriculum; a chapter without one comes last. */
export function byDomain(all: CollectionSummary[]): { title: string; chapters: CollectionSummary[] }[] {
  const chapters = all.filter((c) => c.kind === 'chapter' && c.track === 'fi')
  const groups = Domain.options.map((d) => ({ title: DOMAIN_TITLES[d], chapters: chapters.filter((c) => c.domain === d) }))
  groups.push({ title: 'Other chapters', chapters: chapters.filter((c) => c.domain === null) })
  return groups.filter((g) => g.chapters.length > 0)
}

export const settledWords = ({ settled, total }: Pick<CollectionSummary, 'settled' | 'total'>) => `${settled} of ${total} settled`
