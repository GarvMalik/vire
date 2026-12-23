/** The order of a choice card's options. Pure: the same card at the same attempt always reads the same. */

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** A Fisher-Yates shuffle seeded by the card and the attempt. */
export function shuffled<T>(items: readonly T[], seed: string): T[] {
  const out = [...items]
  let state = hash(seed)
  for (let i = out.length - 1; i > 0; i--) {
    state = hash(`${seed}:${state}:${i}`)
    const j = state % (i + 1)
    const a = out[i] as T
    out[i] = out[j] as T
    out[j] = a
  }
  return out
}
