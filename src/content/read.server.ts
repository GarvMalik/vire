/** Reads and validates the supplied content. Used by the content check and by the sync into the database. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { z } from 'zod'
import { Chapter, ConfusionSets, Manifest, Pack } from '../lib/shared/content'

export type Content = { manifest: Manifest; chapters: Chapter[]; packs: Pack[]; confusion: ConfusionSets }
export type ContentProblem = { file: string; path: string; message: string }

const jsonFiles = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.json'))
        .sort()
        .map((name) => join(dir, name))
    : []

/** Reads everything it can, and says what is wrong with the rest. Chapters and packs come in the manifest's order. */
export function readContent(dir: string): { content: Content; problems: ContentProblem[] } {
  const problems: ContentProblem[] = []
  const read = <T>(file: string, schema: z.ZodType<T>): T[] => {
    const name = relative(dir, file)
    try {
      const parsed = schema.safeParse(JSON.parse(readFileSync(file, 'utf8')))
      if (parsed.success) return [parsed.data]
      for (const issue of parsed.error.issues) problems.push({ file: name, path: issue.path.join('.'), message: issue.message })
    } catch (error) {
      problems.push({ file: name, path: '', message: error instanceof Error ? error.message : 'cannot be read' })
    }
    return []
  }

  const manifest = read(join(dir, 'manifest.json'), Manifest)[0] ?? { chapters: [], packs: [] }
  const order = new Map([...manifest.chapters, ...manifest.packs].map((entry, i) => [entry.key, i]))
  const inOrder = <T extends { key: string }>(items: T[]) =>
    items.sort((a, b) => (order.get(a.key) ?? Infinity) - (order.get(b.key) ?? Infinity) || a.key.localeCompare(b.key))

  return {
    content: {
      manifest,
      chapters: inOrder(jsonFiles(join(dir, 'chapters')).flatMap((file) => read(file, Chapter))),
      packs: inOrder(jsonFiles(join(dir, 'packs')).flatMap((file) => read(file, Pack))),
      confusion: read(join(dir, 'confusion.json'), ConfusionSets)[0] ?? [],
    },
    problems,
  }
}
