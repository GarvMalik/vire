import type { CollectionSummary } from '~/lib/shared/library'

/** The headings over the packs on Decks, each with the beginnings of the keys of its packs (R7.1.6). */
const GROUPS = [
  { title: 'British slang', keys: ['slang-british'] },
  { title: 'American slang', keys: ['slang-american'] },
  { title: 'Gen Z & internet', keys: ['slang-genz'] },
  { title: 'Everyday idioms & reactions', keys: ['idioms', 'rare-finds', 'phrasal-verbs'] },
  { title: 'Precision & C1 swaps', keys: ['precision', 'c1-swaps'] },
] as const

type Pack = Pick<CollectionSummary, 'id' | 'key' | 'track'>

/** The supplied packs under their headings, then the user's own. A list of one kind, as on Words, needs no heading. */
export function packGroups<P extends Pack>(packs: readonly P[]): { title: string | null; packs: P[] }[] {
  const place = ({ key }: P) => (key === null ? 'Your own decks' : (GROUPS.find((g) => g.keys.some((k) => key.startsWith(`en.pack.${k}`)))?.title ?? 'Other packs'))
  if (!packs.some((p) => p.track === 'en' && p.key !== null)) return packs.length > 0 ? [{ title: null, packs: [...packs] }] : []
  return [...GROUPS.map((g) => g.title), 'Other packs', 'Your own decks'].map((title) => ({ title, packs: packs.filter((p) => place(p) === title) })).filter((g) => g.packs.length > 0)
}
