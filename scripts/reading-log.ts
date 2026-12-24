/**
 * Who has read what (R7.2.4). `curriculum/reading-log.txt` holds one line for each reading:
 *
 *   2026-12-23 | early-ai | chapters/verbs/type-1 | only (text) puhua asua
 *   2026-12-24 | person | packs/health/00-health | only flunssa kuume | Asked for one change, made.
 *
 * `person` is someone who speaks the language, and makes an item `reviewed`. `ai` is a second AI reader,
 * which corrects but no longer does. `early-ai` is one from before Phase 7.2, which still counts. It names every item, so
 * that one added later is not taken for read. `(text)` is the chapter's own text.
 */
export type Reader = 'person' | 'ai' | 'early-ai'
type Reading = { date: string; reader: Reader; file: string; scope: 'all' | 'only' | 'except'; slugs: string[]; line: number }
export type ReadingLog = Reading[]

/** What stands for a chapter's own text, beside the slugs of its items. */
export const CHAPTER_TEXT = null
const TEXT = '(text)'
/** After this day the early readings are closed. */
const LAST_EARLY = '2026-12-24'

export function parseReadingLog(source: string): { log: ReadingLog; errors: string[] } {
  const log: ReadingLog = []
  const errors: string[] = []
  source.split('\n').forEach((raw, i) => {
    const text = raw.trim()
    if (text === '' || text.startsWith('//')) return
    const line = i + 1
    const [date = '', reader = '', file = '', what = ''] = text.split(' | ').map((part) => part.trim())
    const [scope = '', ...slugs] = what.split(/\s+/u)
    if (!/^\d{4}-\d\d-\d\d$/u.test(date)) errors.push(`line ${line}: starts with a day, such as 2026-12-24`)
    else if (reader !== 'person' && reader !== 'ai' && reader !== 'early-ai') errors.push(`line ${line}: the reader is person, ai or early-ai`)
    else if (reader === 'early-ai' && date > LAST_EARLY) errors.push(`line ${line}: early-ai is for readings up to ${LAST_EARLY}; a new one is "ai"`)
    else if (scope !== 'all' && scope !== 'only' && scope !== 'except') errors.push(`line ${line}: says what was read: all, "only a b" or "except a b"`)
    else if ((scope === 'all') !== (slugs.length === 0)) errors.push(`line ${line}: "all" names no items, and "only" and "except" do`)
    else if (reader === 'early-ai' && scope !== 'only') errors.push(`line ${line}: early-ai names what was read: "only a b"`)
    else log.push({ date, reader, file, scope, slugs, line })
  })
  return { log, errors }
}

/** The readers of one item of a file, or of the chapter's own text. A list of single items does not cover that text. */
export function readersOf(log: ReadingLog, file: string, slug: string | null): Set<Reader> {
  const covers = (r: Reading) => r.scope === 'all' || (r.scope === 'only' ? r.slugs.includes(slug ?? TEXT) : slug === null || !r.slugs.includes(slug))
  return new Set(log.filter((r) => r.file === file && covers(r)).map((r) => r.reader))
}

/** Lines that name a file or an item that is not there: the reading would silently count for nothing. */
export function staleLines(log: ReadingLog, slugsOf: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  return log.flatMap((r) => {
    const slugs = slugsOf.get(r.file)
    if (!slugs) return [`line ${r.line}: there is no curriculum/${r.file}.txt`]
    return r.slugs.filter((slug) => slug !== TEXT && !slugs.has(slug)).map((slug) => `line ${r.line}: ${r.file} has no item "${slug}"`)
  })
}
