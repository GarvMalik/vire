/** A reference cell in parts. In `auto|t vie|tiin.` the letters after each `|` are an ending, up to the end of that word (content.ts). */
export function cellParts(cell: string): { text: string; ending: boolean }[] {
  return cell
    .split(/\|(\p{L}*)/u)
    .map((text, i) => ({ text, ending: i % 2 === 1 }))
    .filter((part) => part.text !== '')
}

/** `–` stands for "none". */
export const isNone = (cell: string) => cell.trim() === '–'
