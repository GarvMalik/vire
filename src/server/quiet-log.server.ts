/**
 * Keeps request content out of the log (REQ-019). The framework and Nitro log whole errors, and a
 * parser quotes what it failed to read. Start has no hook for that, so `console.error` and
 * `console.warn` are narrowed: text passes, and anything else is reduced to its name, code and place.
 */

/** Where an error was thrown, as `file.mjs:line:column` only. The rest of a stack can quote the message. */
export function placeOf(error: unknown): string[] {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return []
  const places = error.stack.split('\n').map((line) => /^ {4}at .*?([\w.-]{1,60}\.[mc]?[jt]sx?:\d+:\d+)\)?$/.exec(line)?.[1])
  return places.filter((place) => place !== undefined).slice(0, 3)
}

const safe = (value: unknown, pattern: RegExp, otherwise: string) =>
  typeof value === 'string' && pattern.test(value) ? value : otherwise

export function nameAndCode(value: unknown): string {
  const error = (typeof value === 'object' && value !== null ? value : {}) as { name?: unknown; code?: unknown }
  return JSON.stringify({
    name: safe(error.name, /^[A-Za-z]{1,64}$/, 'unknown'),
    code: safe(error.code, /^[A-Z][A-Z0-9_]{1,63}$/, 'internal'),
    ...(value instanceof Error ? { at: placeOf(value) } : {}),
  })
}

export function logNamesOnly(target: Pick<Console, 'error' | 'warn'> = console): void {
  for (const level of ['error', 'warn'] as const) {
    const write = target[level].bind(target)
    target[level] = (...args: unknown[]) => write(...args.map((arg) => (typeof arg === 'string' ? arg : nameAndCode(arg))))
  }
}
