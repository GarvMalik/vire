/** Shapes that cross between the server functions and the interface. */
import { z } from 'zod'
import { CardAnswer, CardPrompt, type Example, type Mode, type Track } from './card'
import type { NoteKind, Region } from './content'
import type { StudyDay } from './day'
import type { ResolvedPronunciation } from '../finnish/pronunciation'
import type { Comparison } from './remediation'
import { Grade, type Stage } from './scheduling'

export type StudyCard = {
  id: string
  noteId: string
  version: number
  mode: Mode
  track: Track
  /** The chapter or deck. Null during a contrast drill until reveal. */
  collection: string | null
  /** In a contrast drill, the chapter to show once the answer is revealed. Null otherwise. Same rule as `answer`: not rendered before. */
  collectionAfterReveal: string | null
  stage: Stage
  prompt: CardPrompt
  /** Before-reveal pronunciation ONLY for recognition flip prompts (R8.2b.5). Always null for listen/typed/register/upgrade/decide. */
  promptPronunciation: ResolvedPronunciation | null
  /** In memory so that reveal is instant. Must not be rendered before reveal (REQ-006). */
  answer: CardAnswer
  /** After-reveal pronunciation for the revealed target headword (R8.2b.5). Never rendered before reveal. */
  answerPronunciation: { standard: ResolvedPronunciation | null; spoken: ResolvedPronunciation | null }
  /** The item's picture. Same rule as `answer`: not rendered before reveal (REQ-029). */
  picture: string | null
  /** Where the item belongs, for the voice (R7.1.7). Null for Finnish and for what does not say. */
  region: Region | null
  /** Milliseconds from now to the next review for each grade. */
  intervals: Record<Grade, number>
}

/** A calm introduction step shown before an unseen item enters its retrieval wave (R8.2b.3). */
export type TeachCard = {
  cardId: string
  noteId: string
  track: Track
  kind: NoteKind
  lemma: string
  gloss: string | null
  spoken: string | null
  pronunciation: { standard: ResolvedPronunciation | null; spoken: ResolvedPronunciation | null }
  nuance: string | null
  examples: Example[]
  picture: string | null
  region: Region | null
  collection: string | null
  waveIndex: number
  waveTotal: number
}

export type PracticeMode = 'scheduled' | 'cram'
export type CramPreset = 'all' | 'shakiest' | 'recent_lapses'

export type ScopedCollection = {
  id: string
  title: string
  kind: 'chapter' | 'deck'
  track: Track
}

export type SessionView = {
  sessionId: string
  studyDay: StudyDay
  /** 'scheduled' updates FSRS & review_logs; 'cram' writes strictly to practice_logs (R8.2.2, R8.2.3). */
  practiceMode: PracticeMode
  /** Non-null when this session is scoped to one chapter or pack (R8.2.2, R8.2.3). */
  scopedCollection: ScopedCollection | null
  /** Optional 1-based chapter section index for weak-rule cram drills. */
  sectionIndex: number | null
  /** The confusion set, in a contrast drill. Null in the day's ordinary session. */
  contrast: { setId: string; title: string } | null
  /** Non-null when an unseen item in the active micro-wave should be introduced before testing (R8.2b.2, R8.2b.3). */
  teach: TeachCard | null
  /** Null when nothing is left to study now. */
  current: StudyCard | null
  /** Sent ahead so that the next card appears at once. It can change after a grade. */
  upcoming: StudyCard | null
  done: number
  /** Items still in the session. */
  remaining: number
  /** Those of them that have been answered and come back through their learning steps. */
  returning: number
  /** The attempt that undo would take back: the session's newest grade that is not rolled back. */
  lastAttemptId: string | null
  /** When a card still in its learning steps returns, if `current` is null. */
  nextDueAt: number | null
}

export type TodayView = {
  studyDay: StudyDay
  due: { fi: number; en: number }
  fresh: { fi: number; en: number }
  /** From the user's own answer times, or 20 seconds a card before there are any. */
  estimatedMinutes: number
  openSessionId: string | null
  acquiring: { collectionId: string; title: string; settled: number; total: number }[]
  /** When nothing is due: the time of the next card, or null if there are no cards at all. */
  nextDueAt: number | null
  newHeldBack: boolean
  /** Drills that can start now, as REQ-005 defines them. */
  contrast: ContrastOffer[]
  /** Cards flagged as leeches and not yet dealt with. */
  leeches: number
  /** Non-null if supplied course content failed to sync at startup (B7). */
  contentSyncWarning?: string | null
}

export type ContrastOffer = { setId: string; title: string; track: Track; cards: number }

export type AnswerCheck = {
  verdict: 'match' | 'mismatch'
  /** The accepted form it matched. */
  matched: string | null
  /** Why a real word is not the answer here, or that only ä/a or ö/o differ. */
  reason: string | null
  /** For a mismatch: what differs, and what kind of mistake it is. */
  comparison: Comparison | null
}

const id = z.uuid()

export const SessionInput = z.object({ sessionId: id })
export const ContrastInput = z.object({ setId: id })
export const ScopedStudyInput = z.object({
  collectionId: id,
  practiceMode: z.enum(['scheduled', 'cram']).default('scheduled'),
  preset: z.enum(['all', 'shakiest', 'recent_lapses']).optional(),
  sectionIndex: z.number().int().min(1).max(20).nullable().optional(),
  maxNew: z.number().int().min(0).max(100).nullable().optional(),
  noteId: id.nullable().optional(),
})
export type ScopedStudyInput = z.input<typeof ScopedStudyInput>
export const BuryInput = z.object({
  cardId: id,
  /** Whole study days to bury (default 1 = return tomorrow at 04:00). */
  days: z.number().int().min(1).max(365).default(1),
  /** Also bury active siblings of the same note (default true). */
  siblings: z.boolean().default(true),
})
export type BuryInput = z.input<typeof BuryInput>
export type BuryResult = { cardId: string; buriedUntilDay: StudyDay; buriedCount: number }
export const MarkIntroducedInput = z.object({
  sessionId: id,
  cardId: id,
  /** When true ("I already know this"), immediately pin this card for normal retrieval testing (R8.2b.3). */
  testNow: z.boolean().default(false),
})
export type MarkIntroducedInput = z.input<typeof MarkIntroducedInput>
/** For a listening card that cannot be played: another card of its note takes its place, or it waits for another day. */
export const SwapInput = z.object({ sessionId: id, cardId: id })
/** Names the grade to take back, so that a repeated request cannot take back an earlier one too. */
export const UndoInput = z.object({ sessionId: id, attemptId: id })
export type UndoInput = z.infer<typeof UndoInput>
export const CardInput = z.object({ cardId: id })
export const CheckInput = z.object({ cardId: id, text: z.string().max(600) })
export const GradeInput = z.object({
  sessionId: id,
  /** Made once per attempt. Sending the same one again returns the first result. */
  attemptId: id,
  cardId: id,
  version: z.number().int().min(0),
  grade: Grade,
  durationMs: z.number().int().min(0).max(3_600_000),
  answerText: z.string().max(600).nullable(),
})
export type GradeInput = z.infer<typeof GradeInput>

export const EditCardInput = z.object({
  cardId: id,
  version: z.number().int().min(0),
  prompt: CardPrompt,
  answer: CardAnswer,
})
export type EditCardInput = z.infer<typeof EditCardInput>

/** One sequential prompt-pause-answer item for the Hands-Free Audio-Only Drill (R8.4.5). */
export type AudioDrillItem = {
  cardId: string
  noteId: string
  lemma: string
  promptText: string
  promptLang: Track
  answerText: string
  answerLang: Track
  region: Region | null
}

export type AudioDrillView = {
  collectionId: string
  title: string
  kind: 'chapter' | 'deck'
  track: Track
  items: AudioDrillItem[]
}

export const AudioDrillInput = z.object({ collectionId: id })
export type AudioDrillInput = z.infer<typeof AudioDrillInput>

export const LogAudioDrillInput = z.object({
  attemptId: id,
  cardId: id,
  collectionId: id,
  durationMs: z.number().int().min(0).max(3_600_000),
})
export type LogAudioDrillInput = z.infer<typeof LogAudioDrillInput>
