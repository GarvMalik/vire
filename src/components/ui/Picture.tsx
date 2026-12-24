import { useEffect, useState } from 'react'

/** One small file for each picture, fetched when it is needed. */
const files = import.meta.glob<string>('../../pictures/*.svg', { query: '?raw', import: 'default' })
const loaded = new Map<string, string>()

/** Call it when a card comes up, so that its picture is there the moment the answer is revealed. */
export async function loadPicture(name: string | null | undefined): Promise<string | null> {
  if (!name) return null
  const ready = loaded.get(name)
  if (ready) return ready
  try {
    const svg = await files[`../../pictures/${name}.svg`]?.()
    if (!svg) return null
    loaded.set(name, svg)
    return svg
  } catch {
    // The app may have been stopped. The word says the same without its picture.
    return null
  }
}

/** A teaching picture beside its word (DESIGN.md section 5). The text says the same, so screen readers skip it. */
export function Picture({ name }: { name: string }) {
  const [late, setLate] = useState<{ name: string; svg: string } | null>(null)
  const svg = loaded.get(name) ?? (late?.name === name ? late.svg : null)
  useEffect(() => {
    let wanted = true
    void loadPicture(name).then((text) => {
      if (wanted && text) setLate({ name, svg: text })
    })
    return () => {
      wanted = false
    }
  }, [name])
  if (!files[`../../pictures/${name}.svg`]) return null
  // Our own files, which `pnpm content:check` allows to hold plain shapes only. The space is kept while one loads.
  return <div aria-hidden="true" data-picture={name} className="size-24 shrink-0 sm:size-32" {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : {})} />
}
