/**
 * Calm written pronunciation guide (R8.2b.5).
 * Parses `*stressed*` markers into IBM Plex Mono (`type-data`), ink-muted for unstressed
 * syllables and weight 600 ink for stressed syllables. Zero all-caps, zero borders, zero em dashes.
 */
import type { ResolvedPronunciation } from '~/lib/finnish/pronunciation'
import type { Track } from '~/lib/shared/card'

type Segment = { text: string; stressed: boolean }

export function splitStress(respelling: string): Segment[] {
  const out: Segment[] = []
  const pattern = /\*([^*]+)\*/gu
  let last = 0
  for (const match of respelling.matchAll(pattern)) {
    const start = match.index ?? 0
    if (start > last) out.push({ text: respelling.slice(last, start), stressed: false })
    out.push({ text: match[1] ?? '', stressed: true })
    last = start + match[0].length
  }
  if (last < respelling.length) out.push({ text: respelling.slice(last), stressed: false })
  return out
}

export function Pronunciation({
  guide,
  lang,
  className = '',
}: {
  guide: ResolvedPronunciation | null | undefined
  lang?: Track
  className?: string
}) {
  if (!guide?.respelling) return null
  const segments = splitStress(guide.respelling)
  return (
    <p aria-label="Pronunciation" lang={lang} className={`type-data text-ink-muted ${className}`.trim()}>
      {segments.map((seg, i) =>
        seg.stressed ? (
          <strong key={i} className="font-semibold text-ink">
            {seg.text}
          </strong>
        ) : (
          <span key={i}>{seg.text}</span>
        ),
      )}
      {guide.ipa && <span className="ml-3 text-ink-subtle">{guide.ipa}</span>}
    </p>
  )
}
