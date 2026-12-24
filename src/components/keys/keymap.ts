/** DESIGN.md section 7 as a pure function, so that it can be tested without a browser. */
import type { Grade } from '~/lib/shared/scheduling'

export type Command =
  | { type: 'primary' } // Space: reveal, or start from Today
  | { type: 'grade'; grade: Grade }
  | { type: 'undo' }
  | { type: 'edit' }
  | { type: 'capture' }
  | { type: 'help' }
  | { type: 'rail' }
  | { type: 'play'; slow: boolean }
  | { type: 'register' }
  | { type: 'doubt' }
  | { type: 'know' }
  | { type: 'bury' }
  | { type: 'close' }

/**
 * `text` is a field that takes typing, `control` keeps Space and Enter, `page` is anything else.
 * `fresh-answer` is an answer field that nothing has been typed into yet.
 */
export type FocusKind = 'text' | 'fresh-answer' | 'control' | 'page'

export type KeyPress = {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing: boolean
  repeat: boolean
}

export function commandFor(press: KeyPress, focus: FocusKind, singleKeys: boolean): Command | null {
  const { key, metaKey, ctrlKey, altKey, shiftKey, isComposing, repeat } = press
  if (isComposing || repeat) return null
  if (key === 'Escape') return { type: 'close' }

  // `[` needs Alt or AltGr on a Finnish layout, so its modifiers are part of typing it.
  if (key === '[' && !metaKey && (!ctrlKey || altKey)) {
    return focus !== 'text' && focus !== 'fresh-answer' && singleKeys ? { type: 'rail' } : null
  }

  const lower = key.toLowerCase()
  const typing = focus === 'text' || focus === 'fresh-answer'
  if (metaKey || ctrlKey) {
    if (altKey || shiftKey) return null
    if (lower === 'k') return { type: 'capture' }
    // A card puts focus straight into its answer field, so undo has to work there until something is typed.
    if (lower === 'z' && focus !== 'text') return { type: 'undo' }
    return null
  }
  if (altKey || typing) return null
  if (key === ' ') return focus === 'page' && !shiftKey ? { type: 'primary' } : null
  if (!singleKeys) return null

  switch (lower) {
    case '1':
      return { type: 'grade', grade: 1 }
    case '2':
      return { type: 'grade', grade: 2 }
    case '3':
      return { type: 'grade', grade: 3 }
    case '4':
      return { type: 'grade', grade: 4 }
    case 'z':
      return { type: 'undo' }
    case 'e':
      return { type: 'edit' }
    case 'n':
      return { type: 'capture' }
    case 'a':
      return { type: 'play', slow: shiftKey }
    case 'r':
      return { type: 'register' }
    case 'd':
      return { type: 'doubt' }
    case 'k':
      return { type: 'know' }
    case 'b':
      return { type: 'bury' }
    case '?':
      return { type: 'help' }
    default:
      return null
  }
}

/** What the `?` sheet lists. `single` rows are switched off with single-key shortcuts. */
export const SHORTCUTS: { keys: string[]; action: string; single: boolean }[] = [
  { keys: ['Space'], action: 'Show the answer, or start from Today', single: false },
  { keys: ['Enter'], action: 'Check or compare what you wrote', single: false },
  { keys: ['Shift + Enter'], action: 'New line in a rewrite', single: false },
  { keys: ['1', '2', '3', '4'], action: 'Choose an option, before the answer', single: true },
  { keys: ['1', '2'], action: 'A slip, or unsure of the rule, after Again', single: true },
  { keys: ['1', '2', '3', '4'], action: 'Again, Hard, Good, Easy', single: true },
  { keys: ['1', '2'], action: 'Yes or no in the decision tree', single: true },
  { keys: ['1', '…', '9'], action: 'Put a piece into a sentence you build', single: true },
  { keys: ['Backspace'], action: 'Take the last piece back', single: false },
  { keys: ['Z'], action: 'Undo the last grade', single: true },
  { keys: ['Cmd or Ctrl + Z'], action: 'Undo the last grade', single: false },
  { keys: ['E'], action: 'Edit this card', single: true },
  { keys: ['D'], action: 'Mark as doubtful, or take the mark off', single: true },
  { keys: ['K'], action: 'Test a new item right away', single: true },
  { keys: ['B'], action: 'Bury until tomorrow', single: true },
  { keys: ['A'], action: 'Play', single: true },
  { keys: ['Shift + A'], action: 'Play slowly', single: true },
  { keys: ['R'], action: 'Switch between standard and spoken', single: true },
  { keys: ['N'], action: 'Capture', single: true },
  { keys: ['Cmd or Ctrl + K'], action: 'Capture', single: false },
  { keys: ['['], action: 'Narrow or widen the side rail', single: true },
  { keys: ['?'], action: 'This list', single: true },
  { keys: ['Esc'], action: 'Close what is on top', single: false },
]
