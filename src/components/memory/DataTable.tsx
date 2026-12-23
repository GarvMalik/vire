/** A ruled table of figures. The first column names the row; the others are numbers. */
export function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <table className="w-full border-collapse wrap-anywhere">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-border-strong">
          {head.map((title, i) => (
            <th key={title} scope="col" className={`py-2 type-data text-ink-muted ${i === 0 ? 'pr-3 text-left' : 'pl-3 text-right'}`}>
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r} className="border-b border-border">
            {row.map((cell, i) =>
              i === 0 ? (
                <th key={i} scope="row" className="py-1 pr-3 text-left type-data">
                  {cell}
                </th>
              ) : (
                <td key={i} className="py-1 pl-3 text-right type-data">
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function AsTable(props: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <details className="mt-2">
      <summary className="min-h-target cursor-pointer py-3 type-ui text-ink-muted">
        Table<span className="sr-only">: {props.caption}</span>
      </summary>
      <DataTable {...props} />
    </details>
  )
}
