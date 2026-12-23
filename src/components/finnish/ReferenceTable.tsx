import type { Track } from '~/lib/shared/card'
import type { ReferenceTable as Table } from '~/lib/shared/content'
import { Forms } from '../review/Forms'
import { cellParts, isNone } from './table'

/** Stem at weight 400 and ending at 600, so that morphemes are told apart without colour. */
function Cell({ text, lang }: { text: string; lang: Track }) {
  if (isNone(text)) {
    return (
      <>
        <span aria-hidden="true">–</span>
        <span className="sr-only">none</span>
      </>
    )
  }
  if (lang !== 'fi') return <Forms text={text} lang="fi" />
  return cellParts(text).map((part, i) => (part.ending ? <span key={i} className="font-semibold">{part.text}</span> : part.text))
}

const type = (lang: Track) => (lang === 'fi' ? 'type-reading' : 'type-body')

/**
 * Horizontal rules only. A table of three or more columns becomes a ruled list on a narrow screen,
 * so that nothing scrolls sideways.
 */
export function ReferenceTable({ table }: { table: Table }) {
  const stacks = table.columns.length > 2
  const [first, ...others] = table.columns
  return (
    <>
      <table className={`mt-6 w-full border-collapse text-left ${stacks ? 'hidden sm:table' : ''}`}>
        <caption className="mb-2 text-left type-ui">{table.caption}</caption>
        <thead>
          <tr className="border-y border-border-strong">
            {table.columns.map((column, i) => (
              <th key={i} scope="col" className="py-2 pr-4 align-bottom type-data font-normal text-ink-muted last:pr-0">
                <Forms text={column.title} lang="fi" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r} className="border-b border-border">
              {table.columns.map((column, c) => {
                const content = <Cell text={row[c] ?? ''} lang={column.lang} />
                const cls = `py-2 pr-4 align-baseline last:pr-0 ${type(column.lang)}`
                return c === 0 ? (
                  <th key={c} scope="row" lang={column.lang} className={`font-normal ${cls}`}>
                    {content}
                  </th>
                ) : (
                  <td key={c} lang={column.lang} className={cls}>
                    {content}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {stacks && first && (
        <div className="mt-6 sm:hidden">
          <p className="mb-2 type-ui">{table.caption}</p>
          <ul className="border-t border-border-strong">
            {table.rows.map((row, r) => (
              <li key={r} className="border-b border-border py-3">
                <p lang={first.lang} className={type(first.lang)}>
                  <span className="sr-only" lang="en">
                    <Forms text={first.title} lang="fi" />:{' '}
                  </span>
                  <Cell text={row[0] ?? ''} lang={first.lang} />
                </p>
                <dl className="mt-1 grid grid-cols-answer items-baseline gap-x-4">
                  {others.map((column, c) => (
                    <div key={c} className="contents">
                      <dt className="type-data text-ink-muted">
                        <Forms text={column.title} lang="fi" />
                      </dt>
                      <dd lang={column.lang} className={type(column.lang)}>
                        <Cell text={row[c + 1] ?? ''} lang={column.lang} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
