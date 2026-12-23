/** Schemas of the JSON columns that are not already in ~/lib/shared. Every read and write parses. */
import { z } from 'zod'
import { ContentNote, NoteDetail } from '../lib/shared/content'

const SEARCH_TEXT_LIMIT = 20_000
export const NO_DETAIL: NoteDetail = { nuance: null, spoken: null, forms: [], examples: [], strength: null, register: null, collocations: [], near: [] }

/** `text` is what search looks through. Rows from before Phase 3 have no `detail`. */
export const NoteData = z.object({
  text: z.string().max(SEARCH_TEXT_LIMIT),
  gloss: z.string().max(1000).nullable(),
  detail: NoteDetail.default(NO_DETAIL),
})
export type NoteData = z.infer<typeof NoteData>

/** The stored data of a note: `text` holds forms, spoken forms, examples and their glosses. The lemma and gloss are indexed beside it. */
export function noteData(gloss: string | null, detail: NoteDetail = NO_DETAIL): NoteData {
  const words = [
    detail.spoken,
    ...detail.forms.map((f) => f.form),
    ...detail.examples.flatMap((e) => [e.standard, e.spoken, e.regional, e.gloss]),
    ...detail.collocations,
    ...detail.near.map((n) => n.text),
  ]
  const text = words.filter((w) => w !== null).join(' ').normalize('NFC').slice(0, SEARCH_TEXT_LIMIT)
  return { text, gloss, detail }
}

/** `collections.body` of a pack. A chapter's is `ChapterBody`. */
export const PackBody = z.object({ intro: z.string() })

/** A supplied version that waits beside an edited note (`notes.pending_update`). */
export const PendingUpdate = ContentNote

export const SessionQueue = z.array(z.string())

export const LogSettings = z.object({ desiredRetention: z.number(), maximumIntervalDays: z.number() })
export type LogSettings = z.infer<typeof LogSettings>

export const Weights = z.array(z.number()).min(1).max(100)

export const readJson = <T>(schema: z.ZodType<T>, text: string): T => schema.parse(JSON.parse(text))
export const writeJson = <T>(schema: z.ZodType<T>, value: T): string => JSON.stringify(schema.parse(value))
