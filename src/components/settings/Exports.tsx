import type { ExportFormat } from '~/lib/shared/transfer'
import { Download } from './Download'

const EXPORTS: { format: ExportFormat; label: string; about: string }[] = [
  { format: 'json', label: 'Everything (JSON)', about: 'All you have made and done, with your history. Vire can import it.' },
  { format: 'markdown', label: 'Notes and chapters (Markdown)', about: 'To read in any editor.' },
  { format: 'csv', label: 'Cards (CSV)', about: 'For a spreadsheet.' },
  { format: 'anki', label: 'Cards for Anki (text)', about: 'Anki imports it as text.' },
]

export function Exports() {
  return (
    <ul className="max-w-measure">
      {EXPORTS.map(({ format, label, about }) => (
        <li key={format} className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 border-b border-border py-3">
          <span className="type-data text-ink-muted">{about}</span>
          <Download href={`/export/${format}`} label={label} />
        </li>
      ))}
    </ul>
  )
}
