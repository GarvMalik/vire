/** What a thing to learn is made of, whoever wrote it, and the format of the files in src/content. */
import { z } from 'zod'
import { CardAnswer, CardPrompt, Cefr, Example, Mode, PictureName, Track, Turn } from './card'
import { Exercise } from './practice'

const line = z.string().trim().min(1).max(600)
/** Running text. `*form*` marks a cited word form (see `splitForms`). */
const text = z.string().trim().min(1).max(1200)

/** Stable for ever: schedules hang on it. Lower-case ASCII, such as `fi.object.total-object`. */
export const ContentKey = z.string().max(100).regex(/^(fi|en)(\.[a-z0-9]+(-[a-z0-9]+)*){1,4}$/)

export const NoteKind = z.enum(['word', 'phrase', 'sentence', 'concept'])
export type NoteKind = z.infer<typeof NoteKind>
export const ReviewStatus = z.enum(['needs-review', 'reviewed'])
export type ReviewStatus = z.infer<typeof ReviewStatus>

/** Where an English item belongs. Decides the voice as well (R7.1.7). `global` is at home everywhere. */
export const Region = z.enum(['british', 'american', 'australian', 'global'])
export type Region = z.infer<typeof Region>
/** `none` is safe at work. `offensive` is for recognition only. */
export const Rudeness = z.enum(['none', 'mild', 'rude', 'offensive'])
export type Rudeness = z.infer<typeof Rudeness>
/** `current` is popular now and may pass, `established` has lasted, `dated` sounds old-fashioned. */
export const Currency = z.enum(['established', 'current', 'dated'])
export type Currency = z.infer<typeof Currency>
/** 1 is heard every day, 2 is common, 3 is rare. New cards of a pack come in this order from Phase 7.5. */
export const Tier = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type Tier = z.infer<typeof Tier>

/** Offline written pronunciation guide for words and short phrases (R8.2b.4). `*...*` marks stressed syllables. */
export const PronunciationGuide = z.object({
  respelling: line,
  ipa: line.optional(),
  spokenRespelling: line.optional(),
})
export type PronunciationGuide = z.infer<typeof PronunciationGuide>

/** The part of a note that is read, not tested. */
export const NoteDetail = z.object({
  /** How it is used, and what the gloss does not say. */
  nuance: text.nullable(),
  /** Finnish: the spoken form, equal to the lemma if speech does not differ. Null for English and for concepts. */
  spoken: line.nullable(),
  /** Principal parts, such as { label: 'partitive', form: 'pöytää' }. */
  forms: z.array(z.object({ label: line, form: line })).max(12),
  examples: z.array(Example).max(6),
  /** English items: how strong or certain it is, its register, and what it goes with. */
  strength: line.nullable().default(null),
  register: line.nullable().default(null),
  collocations: z.array(line).max(6).default([]),
  /** Near-synonyms, each with the difference. */
  near: z.array(z.object({ text: line, difference: line })).max(4).default([]),
  /** Shows the meaning (REQ-029). Absent, never null, when there is none: a default would change the hash of every item. */
  picture: PictureName.optional(),
  /** A whole conversation (REQ-034). Absent, never null, for the same reason. */
  dialogue: z.array(Turn).min(3).max(4).optional(),
  /** Someone who speaks the language has read it (R7.2.4). Absent otherwise, also after an edit. */
  readBy: z.literal('person').optional(),
  /** English items (R7.1.4). Absent, never null, for the same reason. */
  region: Region.optional(),
  rudeness: Rudeness.optional(),
  currency: Currency.optional(),
  /** The month in which `currency` was last judged, such as `2026-12`. */
  checkedAt: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/).optional(),
  tier: Tier.optional(),
  /** The feeling it carries, and where it stops fitting. */
  emotionalTone: line.optional(),
  registerBoundary: line.optional(),
  /** What to say where slang does not fit. */
  neutralEquivalent: line.optional(),
  literalMeaning: line.optional(),
  /** Where the expression comes from. Where the item comes from is `source`. */
  origin: line.optional(),
  /** Optional written pronunciation guide (R8.2b.4). Absent, never null, when unset. */
  pronunciation: PronunciationGuide.optional(),
})
export type NoteDetail = z.infer<typeof NoteDetail>

export const NoteCard = z.object({ mode: Mode, prompt: CardPrompt, answer: CardAnswer })
export type NoteCard = z.infer<typeof NoteCard>

/** Where an item comes from (REQ-022). */
const provenance = {
  source: line,
  licence: line,
  reviewStatus: ReviewStatus,
  /** What the author or a reader is unsure of. `needs-review` without one has only not been read (R7.2.4). */
  doubt: line.nullable(),
}

export const ContentNote = z.object({
  key: ContentKey,
  kind: NoteKind,
  lemma: line,
  pos: line.nullable(),
  /** An editorial estimate on vocabulary. */
  cefr: Cefr,
  gloss: line.nullable(),
  detail: NoteDetail,
  cards: z.array(NoteCard).min(1).max(5),
  ...provenance,
})
export type ContentNote = z.infer<typeof ContentNote>

/**
 * A reference table. In a Finnish cell `|` divides stem and ending: `pöydä|llä`. A cell can hold more
 * than one form, separated by ` / `, and `–` stands for "none".
 */
export const ReferenceTable = z.object({
  caption: line,
  columns: z.array(z.object({ title: line, lang: Track })).min(2).max(6),
  rows: z.array(z.array(line)).min(1).max(24),
})
export type ReferenceTable = z.infer<typeof ReferenceTable>

export const ChapterBody = z.object({
  /** The idea in one paragraph: understand it before memorising. */
  idea: text,
  sections: z
    .array(
      z.object({
        heading: line,
        text,
        examples: z.array(Example).max(8),
        table: ReferenceTable.nullable(),
        /** The items this section explains, so that a mistake leads here (R7.3.4). Absent, never empty, in a chapter that does not say. */
        items: z.array(ContentKey).min(1).max(20).optional(),
        exercises: z.array(Exercise).min(1).max(8).optional(),
      }),
    )
    .min(1)
    .max(8),
  /** Chapters this one is mixed up with, and how to tell them apart. */
  confusedWith: z.array(z.object({ key: ContentKey, why: line })).max(4),
})
export type ChapterBody = z.infer<typeof ChapterBody>

export const Domain = z.enum(['sounds', 'verbs', 'nouns', 'object', 'rections', 'sentences', 'spoken'])
export type Domain = z.infer<typeof Domain>
export const DOMAIN_TITLES: Record<Domain, string> = {
  sounds: 'Sounds and length',
  verbs: 'Verbs',
  nouns: 'Nouns, cases and word types',
  object: 'The object',
  rections: 'Rections',
  sentences: 'Sentence types and constructions',
  spoken: 'Spoken Finnish and region',
}

/** One file: src/content/chapters/<domain>/<name>.json */
export const Chapter = z.object({
  key: ContentKey,
  domain: Domain,
  title: line,
  cefr: Cefr,
  body: ChapterBody,
  /** At least 6, so that a block can be filled although siblings are held back (REQ-026). */
  notes: z.array(ContentNote).min(6).max(16),
  ...provenance,
})
export type Chapter = z.infer<typeof Chapter>

/** One file: src/content/packs/<name>.json. Vocabulary packs of either language. */
export const Pack = z.object({
  key: ContentKey,
  track: Track,
  title: line,
  intro: text,
  notes: z.array(ContentNote).min(1).max(500),
})
export type Pack = z.infer<typeof Pack>

/** src/content/manifest.json: everything that will be supplied, in the order it is offered. */
export const Manifest = z.object({
  chapters: z.array(z.object({ key: ContentKey, domain: Domain, title: line, cefr: Cefr })).min(1),
  packs: z.array(z.object({ key: ContentKey, track: Track, title: line, items: z.number().int().positive() })).min(1),
})
export type Manifest = z.infer<typeof Manifest>

/** src/content/confusion.json. Members are chapters. */
export const ConfusionSets = z.array(z.object({ key: ContentKey, title: line, members: z.array(ContentKey).min(2).max(6) }))
export type ConfusionSets = z.infer<typeof ConfusionSets>
