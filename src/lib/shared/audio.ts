/** Speech (REQ-011, architecture.md section 8). */
import { z } from 'zod'
import { Track } from './card'
import { Region } from './content'
import type { Result } from './result'

export const Rate = z.enum(['normal', 'slow'])
export type Rate = z.infer<typeof Rate>

/** `text` is what is said, so spoken Finnish is written as spoken. */
export const SpeakInput = z.object({
  text: z.string().trim().min(1).max(600),
  lang: Track,
  rate: Rate,
  /** Where an English item belongs, which decides the accent (R7.1.7). Without it, and for what is at home everywhere, British. */
  region: Region.optional(),
})
export type SpeakInput = z.infer<typeof SpeakInput>

/** The accent an item is read in. Finnish has one. */
export const localeOf = (lang: Track, region?: Region): 'fi-FI' | EnglishLocale =>
  lang === 'fi' ? 'fi-FI' : region === 'american' ? 'en-US' : region === 'australian' ? 'en-AU' : 'en-GB'
export type EnglishLocale = 'en-GB' | 'en-US' | 'en-AU'

export type SpeakView =
  /** `slowBy`: play it at this speed and keep the pitch, because the voice has no slow version. Otherwise 1. */
  | { kind: 'file'; url: string; voice: string; slowBy: number }
  /** No voice on the server can say it, so the browser's own voice is used, and named as such. */
  | { kind: 'browser' }

export interface AudioApi {
  speak(args: { data: SpeakInput }): Promise<Result<SpeakView>>
}
