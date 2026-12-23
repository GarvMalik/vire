/** Chapters, words, search and doubtful items: shapes that cross between the server functions and the interface. */
import { z } from 'zod'
import { Track, type Cefr } from './card'
import type { ChapterBody, Domain, NoteCard, NoteDetail, NoteKind, ReviewStatus } from './content'
import type { Result } from './result'

const id = z.uuid()

export type CollectionSummary = {
  id: string
  /** The supplied content's own key, such as `fi.object.decision`. Null for the user's own. */
  key: string | null
  kind: 'chapter' | 'deck'
  track: Track
  domain: Domain | null
  title: string
  cefr: Cefr | null
  /** New cards come only from collections the user has started (REQ-024). */
  started: boolean
  settled: number
  total: number
}

export type NoteHit = {
  id: string
  track: Track
  kind: NoteKind
  lemma: string
  gloss: string | null
  cefr: Cefr | null
  reviewStatus: ReviewStatus
  /** The user's own mark (REQ-022). */
  doubtful: boolean
}

/** In the list of doubtful items: one the user marked, or a supplied one whose author was not sure. */
export type DoubtfulHit = NoteHit & { doubtNote: string | null; authorDoubt: string | null }

export type ChapterView = CollectionSummary & {
  /** Null for a deck, or a chapter of the user's own without text. */
  body: ChapterBody | null
  /** What a pack is for. Null for a chapter, whose text is `body`. */
  intro: string | null
  /** What `body.confusedWith` points to, for the chapters that are there. */
  related: { key: string; id: string; title: string }[]
  notes: NoteHit[]
}

export type NoteView = NoteHit & {
  pos: string | null
  origin: 'supplied' | 'user'
  detail: NoteDetail
  cards: (NoteCard & { id: string; version: number; suspended: boolean })[]
  collections: { id: string; title: string }[]
  source: string
  licence: string
  /** What the author was unsure of, and what the user wrote when marking it. */
  authorDoubt: string | null
  doubtNote: string | null
  edited: boolean
  /** A newer supplied version of an item the user has edited (REQ-012). */
  update: { lemma: string; gloss: string | null; detail: NoteDetail; cards: NoteCard[] } | null
}

export const PAGE_SIZE = 50
export const ListNotesInput = z.object({
  track: Track.nullable(),
  collectionId: id.nullable(),
  /** Empty lists everything. */
  query: z.string().trim().max(200),
  offset: z.number().int().min(0).max(100_000),
})
export type ListNotesInput = z.input<typeof ListNotesInput>
export type NoteList = {
  hits: NoteHit[]
  total: number
  /** Nothing matched exactly, so ä/a and ö/o were treated alike. */
  folded: boolean
}

export const IdInput = z.object({ id })
export const StartCollectionInput = z.object({ id, started: z.boolean() })
/** Null takes the mark off. */
export const MarkDoubtInput = z.object({ id, note: z.string().trim().max(600).nullable() })
export const ChooseVersionInput = z.object({ id, keep: z.enum(['mine', 'supplied']) })

export interface LibraryApi {
  listCollections(): Promise<Result<CollectionSummary[]>>
  getChapter(args: { data: { id: string } }): Promise<Result<ChapterView>>
  /** Stopping keeps cards already seen in review, and only holds back the new ones. */
  startCollection(args: { data: { id: string; started: boolean } }): Promise<Result<CollectionSummary>>
  listNotes(args: { data: ListNotesInput }): Promise<Result<NoteList>>
  getNote(args: { data: { id: string } }): Promise<Result<NoteView>>
  markDoubt(args: { data: z.input<typeof MarkDoubtInput> }): Promise<Result<NoteView>>
  /** What the user marked, and the supplied items whose author was not sure. */
  listDoubtful(): Promise<Result<DoubtfulHit[]>>
  /** Settles an item that has both an edit and a newer supplied version. Schedules are kept either way. */
  chooseVersion(args: { data: z.input<typeof ChooseVersionInput> }): Promise<Result<NoteView>>
}
