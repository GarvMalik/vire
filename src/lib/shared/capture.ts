/** Quick capture (REQ-009, REQ-016, REQ-021; architecture.md section 6). */
import { z } from 'zod'
import { Cefr, Track } from './card'
import { NoteCard, NoteDetail, NoteKind } from './content'
import type { NoteHit, NoteView } from './library'
import type { Result } from './result'

const id = z.uuid()
const line = z.string().trim().min(1).max(600)

export const CAPTURE_LIMIT = 5000
export const CaptureKind = z.enum(['fi-word', 'fi-text', 'en-item', 'concept', 'link'])
export type CaptureKind = z.infer<typeof CaptureKind>

/** What the user can edit before accepting, and what manual entry fills in. */
export const DraftNote = z.object({
  track: Track,
  kind: NoteKind,
  lemma: line,
  pos: line.nullable(),
  cefr: Cefr.nullable(),
  gloss: line.nullable(),
  detail: NoteDetail,
  cards: z.array(NoteCard).max(5),
})
export type DraftNote = z.infer<typeof DraftNote>

/** A Finnish form the analyser does not know. `card` is its place in `cards`, or null if it is in the note. */
export type FormWarning = { form: string; card: number | null; where: string }

/** One suggested note. `selected` has one entry per card: those with a warning start as false. */
export type Suggestion = { note: DraftNote; warnings: FormWarning[]; selected: boolean[] }

/** Offline Finnish morphological analysis pre-fill for captures (R8.4.3). */
export const AnalysisPrefill = z.object({
  lemma: z.string().max(200).nullable(),
  pos: z.string().max(80).nullable(),
  form: z.string().max(120).nullable(),
  compound: z.array(z.string().max(200)).max(12),
})
export type AnalysisPrefill = z.infer<typeof AnalysisPrefill>

export type CaptureView = {
  id: string
  text: string
  kind: CaptureKind
  link: { url: string; title: string | null } | null
  /** `manual`: there is no key, so the user fills in the form. `failed`: the text is kept and can be sent again. */
  status: 'recognised' | 'manual' | 'ready' | 'failed'
  /** Said to the user when `manual` or `failed`. */
  message: string | null
  /** Closest first. Shown before anything is sent for enrichment. */
  duplicates: (NoteHit & { match: 'exact' | 'lemma' | 'similar' })[]
  suggestions: Suggestion[]
  /** Offline Finnish morphological BASEFORM/CLASS/SIJAMUOTO pre-fill (R8.4.3). */
  analysis?: AnalysisPrefill | null
  /** Optional source context from URL prefill (?source=..., R8.4.3). */
  source?: string | null
}

export const RecogniseInput = z.object({
  text: z.string().trim().min(1).max(CAPTURE_LIMIT),
  /** Set when the user corrects what was recognised. */
  kind: CaptureKind.nullable(),
  /** Set when an open capture is changed rather than started. */
  id: id.nullable(),
  /** When true, save straight to the pending inbox without starting enrichment or manual edit (R8.4.3). */
  inbox: z.boolean().optional(),
  /** Optional source URL or book note passed from /capture?source=... (R8.4.3). */
  source: z.string().trim().max(300).nullable().optional(),
})
export const AcceptInput = z.object({
  id,
  /** Everything the user kept, sent at once: one suggestion can be one of several from the same text. */
  notes: z.array(DraftNote.extend({ cards: z.array(NoteCard).min(1).max(5) })).min(1).max(10),
  /** The deck they go into. Null: the deck "My words" of that track, made when first needed. */
  collectionId: id.nullable(),
})
export type AcceptInput = z.infer<typeof AcceptInput>

export interface CaptureApi {
  /** Local only: recognises the kind, saves the text and finds duplicates. */
  recognise(args: { data: z.input<typeof RecogniseInput> }): Promise<Result<CaptureView>>
  /** Fetches a link, or asks the model. Returns a view with `failed` rather than an error, so the text stays. */
  enrich(args: { data: { id: string } }): Promise<Result<CaptureView>>
  /** The only step that adds anything to study. Accepting the same capture twice adds it once. */
  accept(args: { data: z.input<typeof AcceptInput> }): Promise<Result<NoteView[]>>
  discard(args: { data: { id: string } }): Promise<Result<null>>
  /** Captures left open, newest first. */
  listOpen(): Promise<Result<CaptureView[]>>
}
