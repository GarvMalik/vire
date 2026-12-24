/** Chapters, words, search and doubtful items: shapes that cross between the server functions and the interface. */
import { z } from 'zod'
import { CardAnswer, CardPrompt, Cefr, Example, Track } from './card'
import { PronunciationGuide, Region, Tier, type ChapterBody, type Domain, type NoteCard, type NoteDetail, type NoteKind, type ReviewStatus } from './content'
import type { ExerciseCheck, ExerciseInput } from './practice'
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
  /** When one of its cards was last reviewed. */
  seenAt: number | null
  /** How many items nobody has read, and how many are in doubt (R7.2.4). */
  unread: number
  inDoubt: number
}

/** The filters of the long lists (REQ-027). */
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const
/** Everything is in exactly one: nothing seen, something seen, or all that is studied settled. */
export const PROGRESS = ['new', 'learning', 'settled'] as const
export const ORDERS = ['usual', 'seen'] as const
/** `safe` is what may be said at work. `rude` takes in what is offensive. For Decks only (R7.1.5). */
export const RUDENESS = ['safe', 'mild', 'rude'] as const
/** `unread`: `needs-review`, with nothing that anyone is unsure of. `doubt`: what "Doubtful items" lists (R7.2.4). */
export const READING = ['unread', 'doubt'] as const
export type Filters = {
  level: (typeof LEVELS)[number] | null
  progress: (typeof PROGRESS)[number] | null
  order: (typeof ORDERS)[number]
  reading: (typeof READING)[number] | null
  region: Region | null
  rudeness: (typeof RUDENESS)[number] | null
  tier: Tier | null
}
export const NO_FILTERS: Filters = { level: null, progress: null, order: 'usual', reading: null, region: null, rudeness: null, tier: null }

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
  /** A supplied item whose author or reader was not sure. */
  unsure: boolean
  /** When one of its cards was last reviewed. */
  seenAt: number | null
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

export type PackView = Omit<ChapterView, 'notes'>

export type NoteView = NoteHit & {
  pos: string | null
  origin: 'supplied' | 'user'
  detail: NoteDetail
  cards: (NoteCard & {
    id: string
    version: number
    suspended: boolean
    /** Left the course in an update. */
    withdrawn: boolean
    state: number
    /** Days until predicted recall falls to 90% (scheduler.s90); 0 for a new card. */
    s90Days: number
    dueAt: number
    buriedUntilDay: string | null
  })[]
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
  level: z.enum(LEVELS).nullable().default(null),
  progress: z.enum(PROGRESS).nullable().default(null),
  order: z.enum(ORDERS).default('usual'),
  reading: z.enum(READING).nullable().default(null),
  region: Region.nullable().default(null),
  rudeness: z.enum(RUDENESS).nullable().default(null),
  tier: Tier.nullable().default(null),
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

/** B4: inline editing of an item's fields and adding a card to an existing item. */
export const EditNoteInput = z.object({
  id,
  lemma: z.string().trim().min(1).max(300),
  pos: z.string().trim().max(100).nullable(),
  cefr: Cefr.nullable(),
  gloss: z.string().trim().max(600).nullable(),
  nuance: z.string().trim().max(1200).nullable(),
  spoken: z.string().trim().max(300).nullable(),
  pronunciation: PronunciationGuide.nullable().optional(),
  examples: z.array(Example).max(8),
})
export type EditNoteInput = z.input<typeof EditNoteInput>

export const AddCardInput = z.object({
  noteId: id,
  mode: z.enum(['flip', 'typed']),
  prompt: CardPrompt,
  answer: CardAnswer,
})
export type AddCardInput = z.input<typeof AddCardInput>

/** B3: soft-delete and undo for notes, cards, and user collections. */
export const DeleteNoteResult = z.object({ id, cardsDeleted: z.number().int().min(0) })
export type DeleteNoteResult = z.infer<typeof DeleteNoteResult>
export const DeleteCollectionResult = z.object({ id, orphanedNotesDeleted: z.number().int().min(0) })
export type DeleteCollectionResult = z.infer<typeof DeleteCollectionResult>

/** The user's own chapters and decks (REQ-012). `text` becomes the idea of a chapter. */
const own = { title: z.string().trim().min(1).max(200), cefr: Cefr.nullable(), text: z.string().trim().max(1200).nullable() }
export const CreateCollectionInput = z.object({ kind: z.enum(['chapter', 'deck']), track: Track, ...own })
export const UpdateCollectionInput = z.object({ id, ...own })
export const MembershipInput = z.object({ noteId: id, collectionId: id, member: z.boolean() })
export type ConfusionSetView = { id: string; title: string; origin: 'supplied' | 'user'; members: { id: string; title: string }[] }
/** A null id makes a set. Supplied sets cannot be changed. */
export const SaveSetInput = z.object({ id: id.nullable(), title: own.title, members: z.array(id).min(2).max(6) })

export interface LibraryApi {
  createCollection(args: { data: z.input<typeof CreateCollectionInput> }): Promise<Result<CollectionSummary>>
  /** Only the user's own. */
  updateCollection(args: { data: z.input<typeof UpdateCollectionInput> }): Promise<Result<CollectionSummary>>
  /** Taking out the last membership is refused: a card belongs somewhere. */
  setMembership(args: { data: z.input<typeof MembershipInput> }): Promise<Result<NoteView>>
  listConfusionSets(): Promise<Result<ConfusionSetView[]>>
  saveConfusionSet(args: { data: z.input<typeof SaveSetInput> }): Promise<Result<ConfusionSetView[]>>
  listCollections(): Promise<Result<CollectionSummary[]>>
  getChapter(args: { data: { id: string } }): Promise<Result<ChapterView>>
  /** A chapter or deck without its items, which `listNotes` gives page by page (R7.1.5). */
  getPack(args: { data: { id: string } }): Promise<Result<PackView>>
  /** Stopping keeps cards already seen in review, and only holds back the new ones. */
  startCollection(args: { data: { id: string; started: boolean } }): Promise<Result<CollectionSummary>>
  listNotes(args: { data: ListNotesInput }): Promise<Result<NoteList>>
  getNote(args: { data: { id: string } }): Promise<Result<NoteView>>
  markDoubt(args: { data: z.input<typeof MarkDoubtInput> }): Promise<Result<NoteView>>
  /** What the user marked, and the supplied items whose author was not sure. */
  listDoubtful(): Promise<Result<DoubtfulHit[]>>
  /** Settles an item that has both an edit and a newer supplied version. Schedules are kept either way. */
  chooseVersion(args: { data: z.input<typeof ChooseVersionInput> }): Promise<Result<NoteView>>
  /** Checks an exercise of a chapter (REQ-035). Writes nothing. */
  checkExercise(args: { data: ExerciseInput }): Promise<Result<ExerciseCheck>>
  /** B4: edits an item's lemma, gloss, level, nuance, spoken form, and examples, updating FTS5 atomically. */
  editNote(args: { data: EditNoteInput }): Promise<Result<NoteView>>
  /** B4: attaches a new card to an existing item. */
  addCard(args: { data: AddCardInput }): Promise<Result<NoteView>>
  /** B3: soft-deletes an item and its cards while keeping review_logs intact. */
  deleteNote(args: { data: { id: string } }): Promise<Result<DeleteNoteResult>>
  /** B3: restores a soft-deleted item and its cards. */
  restoreNote(args: { data: { id: string } }): Promise<Result<NoteView>>
  /** B3: soft-deletes a single card while keeping review_logs intact. */
  deleteCard(args: { data: { id: string } }): Promise<Result<NoteView>>
  /** B3: restores a soft-deleted card. */
  restoreCard(args: { data: { id: string } }): Promise<Result<NoteView>>
  /** B3: deletes a user-owned chapter or deck, soft-deleting any notes left with no collection. */
  deleteCollection(args: { data: { id: string } }): Promise<Result<DeleteCollectionResult>>
}
