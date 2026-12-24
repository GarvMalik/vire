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
    const file = await files[`../../pictures/${name}.svg`]?.()
    if (!file) return null
    // The parts of a drawing are named after its word, `huivi-1`. The page may not hold that before the answer (REQ-006).
    const part = `picture-${loaded.size}-`
    const svg = file.replaceAll(`id="${name}-`, `id="${part}`).replaceAll(`url(#${name}-`, `url(#${part}`)
    loaded.set(name, svg)
    return svg
  } catch {
    // The app may have been stopped. The word says the same without its picture.
    return null
  }
}

/**
 * A teaching picture (DESIGN.md section 5). Beside its word the text says the same, so screen readers skip it.
 * With `alt` it is the question itself: screen readers say it, and it stands in if the picture cannot be loaded.
 */
export function Picture({ name, alt }: { name: string; alt?: string }) {
  const [late, setLate] = useState<{ name: string; svg: string | null } | null>(null)
  const svg = loaded.get(name) ?? (late?.name === name ? late.svg : null)
  useEffect(() => {
    let wanted = true
    void loadPicture(name).then((text) => {
      if (wanted) setLate({ name, svg: text })
    })
    return () => {
      wanted = false
    }
  }, [name])
  const missing = !files[`../../pictures/${name}.svg`] || (late?.name === name && !svg)
  if (alt && missing) return <p className="type-reading">{alt}</p>
  if (missing) return null
  // Our own files, which `pnpm content:check` allows to hold plain shapes only. The space is kept while one loads.
  const seen = alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true }
  // The name of the file is the word itself, so the page does not hold it while the picture is the question.
  return <div {...seen} data-picture={alt ? '' : name} className="size-24 shrink-0 sm:size-32" {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : {})} />
}
