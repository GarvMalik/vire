import { z } from 'zod'

export const Grade = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
/** 1 Again, 2 Hard, 3 Good, 4 Easy. Same numbers as ts-fsrs. */
export type Grade = z.infer<typeof Grade>
export const GRADES = [1, 2, 3, 4] as const satisfies readonly Grade[]

/** Every field ts-fsrs keeps on an FSRS-7 card, with times as UTC milliseconds. */
export type SchedulerState = {
  state: 0 | 1 | 2 | 3 // new, learning, review, relearning
  scheduleStatus: string
  stability: number
  stabilityFast: number
  difficulty: number
  dueAt: number
  lastReviewAt: number | null
  reps: number
  lapses: number
  scheduledDays: number
  learningStep: number
}

/** How early a card in its learning steps may be shown when nothing else is left in the session. */
export const LEARN_AHEAD_MS = 10 * 60_000

/** Acquisition or settled, as defined in specs/requirements.md. */
export type Stage = 'new' | 'acquisition' | 'settled'

export const DEFAULT_TIMEZONE = 'Europe/Helsinki'

export const FinnishVoice = z.enum(['fi-FI-NooraNeural', 'fi-FI-HarriNeural', 'fi-FI-SelmaNeural'])
export type FinnishVoice = z.infer<typeof FinnishVoice>

export const ElevenLabsModel = z.enum(['eleven_flash_v2_5', 'eleven_v4'])
export type ElevenLabsModel = z.infer<typeof ElevenLabsModel>

export const ExamPlan = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scope: z.enum(['started', 'a1-b1', 'all-fi']).default('started'),
  label: z.string().trim().min(1).max(80).default('Exam target'),
})
export type ExamPlan = z.infer<typeof ExamPlan>

export const Settings = z.object({
  desiredRetention: z.number().min(0.75).max(0.96),
  maximumIntervalDays: z.number().int().min(30).max(36500),
  newPerDay: z.object({ fi: z.number().int().min(0).max(100), en: z.number().int().min(0).max(100) }),
  singleKeyShortcuts: z.boolean(),
  regionalNotes: z.boolean(),
  introduceBeforeTest: z.boolean().default(true),
  mixNewPacks: z.boolean().default(false),
  theme: z.enum(['system', 'light', 'dark']),
  timezone: z.string().min(1).default(DEFAULT_TIMEZONE),
  languageMicroBlockSize: z.number().int().min(5).max(10).default(7),
  a1NewBlockSize: z.number().int().min(3).max(5).default(4),
  finnishVoice: FinnishVoice.default('fi-FI-NooraNeural'),
  elevenLabsModel: ElevenLabsModel.default('eleven_flash_v2_5'),
  examPlan: ExamPlan.nullable().default(null),
})
export type Settings = z.infer<typeof Settings>

export const DEFAULT_SETTINGS: Settings = {
  desiredRetention: 0.9,
  maximumIntervalDays: 365,
  newPerDay: { fi: 10, en: 5 },
  singleKeyShortcuts: true,
  regionalNotes: false,
  introduceBeforeTest: true,
  mixNewPacks: false,
  theme: 'system',
  timezone: DEFAULT_TIMEZONE,
  languageMicroBlockSize: 7,
  a1NewBlockSize: 4,
  finnishVoice: 'fi-FI-NooraNeural',
  elevenLabsModel: 'eleven_flash_v2_5',
  examPlan: null,
}
