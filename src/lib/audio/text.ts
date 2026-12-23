/**
 * Makes text safe to hand to a voice (REQ-011, architecture.md section 8). Pure.
 *
 * Measured on macOS 27: `say` obeys `[[slnc 5000]]` and SSML-like `<break time="20s"/>` in the text it
 * reads, also from standard input. So square brackets, angle brackets and backslashes never reach a voice.
 * Piper reads `[[ … ]]` as raw phonemes, which the same rule covers.
 */
export function speechText(text: string): string {
  return (
    text
      .normalize('NFC')
      // Invisible format characters, such as a soft hyphen, go without leaving a gap.
      .replace(/\p{Cf}/gu, '')
      .replace(/[\p{Cc}\p{Cs}\uFFFE\uFFFF[\]<>\\]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** Whether there is anything to say. */
export const hasWords = (text: string): boolean => /[\p{L}\p{N}]/u.test(text)

const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
export const escapeXml = (text: string): string => text.replace(/[&<>"']/g, (c) => entities[c] ?? c)
