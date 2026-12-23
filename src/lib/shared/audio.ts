/** Speech (REQ-011, architecture.md section 8). */
import { z } from 'zod'
import { Track } from './card'
import type { Result } from './result'

export const Rate = z.enum(['normal', 'slow'])
export type Rate = z.infer<typeof Rate>

/** `text` is what is said, so spoken Finnish is written as spoken. */
export const SpeakInput = z.object({ text: z.string().trim().min(1).max(600), lang: Track, rate: Rate })
export type SpeakInput = z.infer<typeof SpeakInput>

export type SpeakView =
  /** `slowBy`: play it at this speed and keep the pitch, because the voice has no slow version. Otherwise 1. */
  | { kind: 'file'; url: string; voice: string; slowBy: number }
  /** No voice on the server can say it, so the browser's own voice is used, and named as such. */
  | { kind: 'browser' }

export interface AudioApi {
  speak(args: { data: SpeakInput }): Promise<Result<SpeakView>>
}
