/** What the word lists and the note page say in words. Pure. */
import type { Currency } from '~/lib/shared/content'
import { mentions } from '~/lib/shared/follow'
import type { NoteView } from '~/lib/shared/library'

/** An item may not seem to have been read by a person who speaks the language unless one has (R7.2.4). */
export function statusWords({ reviewStatus, origin, track, detail }: Pick<NoteView, 'reviewStatus' | 'origin' | 'track'> & { detail?: Pick<NoteView['detail'], 'readBy'> }): string {
  if (detail?.readBy === 'person') return `Read by a person who speaks ${track === 'fi' ? 'Finnish' : 'English'}.`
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

export const CURRENCY_NAMES: Record<Currency, string> = { established: 'Here to stay', current: 'Popular now, and may pass', dated: 'Sounds a little dated' }

/** `2026-12` as `December 2026` */
export const monthOf = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

type Edited = Pick<NoteView, 'lemma' | 'gloss' | 'detail' | 'cards'>

/** What an edit of an item did to its cards, and which cards still have the old text in a wording of their own (REQ-012). */
export function editedWords(before: Edited, after: Edited): string {
  const cards = (n: number) => `${count(n)} ${n === 1 ? 'card' : 'cards'}`
  const versions = new Map(before.cards.map((c) => [c.id, c.version]))
  const [changed, same] = [after.cards.filter((c) => c.version !== versions.get(c.id)), after.cards.filter((c) => c.version === versions.get(c.id))]
  const texts = ({ lemma, gloss, detail }: Edited) => [lemma, gloss, detail.spoken, ...detail.examples.flatMap((e) => [e.standard, e.spoken, e.gloss])]
  const now = new Set(texts(after))
  const old = texts(before).filter((text): text is string => text !== null && !now.has(text))
  const check = same.filter((c) => old.some((text) => mentions(c, text))).length
  return [
    'Saved.',
    changed.length > 0 && `${cards(changed.length)} changed with it.`,
    check > 0 && `${cards(check)} with wording of ${check === 1 ? 'its' : 'their'} own still ${check === 1 ? 'has' : 'have'} the old text: check ${check === 1 ? 'it' : 'them'} below.`,
  ]
    .filter(Boolean)
    .join(' ')
}
