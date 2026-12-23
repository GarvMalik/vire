/** What the word lists and the note page say in words. Pure. */
import type { NoteView } from '~/lib/shared/library'

/** No item has been read by a person who speaks the language, and none may seem to have been. */
export function statusWords({ reviewStatus, origin, track }: Pick<NoteView, 'reviewStatus' | 'origin' | 'track'>): string {
  const reader = track === 'fi' ? 'No Finnish speaker has checked it.' : 'No person has checked it.'
  if (reviewStatus === 'needs-review') return `${reader.replace('checked it.', 'checked this yet.')} Treat it with some care.`
  return origin === 'user' ? 'Your own item.' : `Checked by a second AI reader. ${reader}`
}

const count = (n: number) => n.toLocaleString('en-GB')

/** `51 to 100 of 1,600` */
export function pageRange(offset: number, shown: number, total: number): string {
  if (total === 0 || shown === 0) return ''
  return total <= shown ? `${count(total)} ${total === 1 ? 'item' : 'items'}` : `${count(offset + 1)} to ${count(offset + shown)} of ${count(total)}`
}

export const MODE_LABELS = { flip: 'Recall', typed: 'Typed', register: 'Register', listen: 'Listening', decide: 'Decision', upgrade: 'Rewrite' } as const
