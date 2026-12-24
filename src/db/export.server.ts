/**
 * Export (REQ-014). Each export reads from one transaction on a connection of its own, so that it is
 * consistent and studying goes on meanwhile. It holds no keys and no file paths.
 */
import type { Transaction } from '@libsql/client'
import { getTableColumns, getTableName, type Column } from 'drizzle-orm'
import { CardAnswer, CardPrompt, type Example } from '../lib/shared/card'
import type { ExportFormat } from '../lib/shared/transfer'
import { NoteData, PackBody } from './json.server'
import { OwnChapterBody } from './library-service.server'
import { connect } from './migrate.server'
import type { Db } from './open.server'
import * as t from './schema'

export const JSON_FORMAT = 'vire'
export const JSON_VERSION = 1
/** Every table except the search indexes and `audio_assets`, each after those it refers to. */
export const EXPORTED_TABLES = [
  t.collections,
  t.notes,
  t.collectionNotes,
  t.cards,
  t.confusionSets,
  t.confusionMembers,
  t.sessions,
  t.weightSets,
  t.studyEpochs,
  t.reviewLogs,
  t.practiceLogs,
  t.remediations,
  t.captures,
  t.settings,
] as const

export const tableName = (table: (typeof EXPORTED_TABLES)[number]): string => getTableName(table)
export const columnNames = (table: (typeof EXPORTED_TABLES)[number]): string[] => Object.values(getTableColumns(table) as Record<string, Column>).map((c) => c.name)

type Raw = Record<string, unknown>
const PAGE = 500

/** A query's rows in pages, so that no export holds a whole table. `query` selects `_at` and takes it as its argument. */
async function* pages(tx: Transaction, query: string): AsyncGenerator<Raw[]> {
  for (let after = 0; ; ) {
    const { rows, columns } = await tx.execute({ sql: query, args: [after] })
    if (rows.length === 0) return
    after = Number(rows[rows.length - 1]?._at)
    yield rows.map((row) => Object.fromEntries(columns.filter((c) => c !== '_at').map((c) => [c, row[c]])))
    if (rows.length < PAGE) return
  }
}

const tablePages = (tx: Transaction, table: (typeof EXPORTED_TABLES)[number]) =>
  pages(tx, `SELECT rowid AS _at, ${columnNames(table).join(', ')} FROM ${tableName(table)} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`)

/** The content sync's list of files it could not read can quote a path, so it stays behind. */
function withoutPaths(row: Raw): Raw {
  if (row.key !== 'content') return row
  const value = JSON.parse(String(row.value)) as Raw
  return Array.isArray(value.broken) && value.broken.length > 0 ? { ...row, value: JSON.stringify({ ...value, broken: [] }) } : row
}

async function* json(tx: Transaction): AsyncGenerator<string> {
  yield `{"format":"${JSON_FORMAT}","version":${JSON_VERSION},"tables":{`
  let comma = ''
  for (const table of EXPORTED_TABLES) {
    yield `${comma}\n"${tableName(table)}":[`
    comma = ','
    let between = '\n'
    for await (const rows of tablePages(tx, table)) {
      const out = table === t.settings ? rows.map(withoutPaths) : rows
      yield between + out.map((r) => JSON.stringify(r)).join(',\n')
      between = ',\n'
    }
    yield ']'
  }
  yield '\n}}\n'
}

// ---- Markdown ----

/** Text stays text: no raw HTML in the output, no image that a viewer would fetch, and no line breaks inside a heading, item or cell. */
const md = (text: string): string => text.replace(/\s+/g, ' ').replace(/\\/g, '\\\\').replace(/</g, '\\<').replace(/!\[/g, '!\\[')
const cell = (text: string): string => md(text).replace(/\|/g, '\\|')
const example = (e: Example): string =>
  `- ${md(e.standard)}${e.spoken ? ` / ${md(e.spoken)}` : ''}${e.gloss ? ` (${md(e.gloss)})` : ''}\n`

function body(kind: string, text: string): string {
  const value: unknown = JSON.parse(text)
  const pack = PackBody.safeParse(value)
  if (kind === 'deck' && pack.success) return `\n${md(pack.data.intro)}\n`
  const chapter = OwnChapterBody.safeParse(value)
  if (!chapter.success) return ''
  let out = `\n${md(chapter.data.idea)}\n`
  for (const section of chapter.data.sections) {
    out += `\n### ${md(section.heading)}\n\n${md(section.text)}\n\n${section.examples.map(example).join('')}`
    const table = section.table
    if (table) {
      const line = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |\n`
      out += `\n${md(table.caption)}\n\n${line(table.columns.map((c) => c.title))}${line(table.columns.map(() => '---'))}${table.rows.map(line).join('')}`
    }
  }
  return out
}

function note(row: Raw): string {
  const data = NoteData.parse(JSON.parse(String(row.data)))
  const { detail } = data
  let out = `- **${md(String(row.lemma))}**${data.gloss ? `: ${md(data.gloss)}` : ''}\n`
  if (detail.nuance) out += `  ${md(detail.nuance)}\n`
  if (detail.forms.length > 0) out += `  ${detail.forms.map((f) => `${md(f.label)} ${md(f.form)}`).join(', ')}\n`
  return out + detail.examples.map((e) => `  ${example(e)}`).join('')
}

async function* markdown(tx: Transaction): AsyncGenerator<string> {
  yield '# Vire: chapters and notes\n'
  const collections = (await tx.execute('SELECT id, kind, title, body FROM collections ORDER BY position, title, id'))
    .rows as unknown as { id: string; kind: string; title: string; body: string | null }[]
  for (const c of collections) {
    let out = `\n## ${md(c.title)}\n`
    if (c.body !== null) out += body(c.kind, c.body)
    const notes = await tx.execute({
      sql: `SELECT n.lemma, n.data FROM collection_notes cn JOIN notes n ON n.id = cn.note_id
            WHERE cn.collection_id = ? AND n.deleted_at IS NULL ORDER BY cn.position, n.id`,
      args: [c.id],
    })
    if (notes.rows.length > 0) out += `\n${notes.rows.map((r) => note(r)).join('')}`
    yield out
  }
  const loose = await tx.execute(
    'SELECT lemma, data FROM notes WHERE deleted_at IS NULL AND id NOT IN (SELECT note_id FROM collection_notes) ORDER BY id',
  )
  if (loose.rows.length > 0) yield `\n## Notes in no chapter\n\n${loose.rows.map((r) => note(r)).join('')}`
}

// ---- CSV and Anki ----

/** A leading quote is added to text a spreadsheet would run. Quotes already there count, so that ours can be told apart. */
const FORMULA = /^'*[=+\-@\t\r]/
/** With Finnish settings a spreadsheet splits at `;`, also inside our quotes, so what follows one can start a cell too. */
const INNER = /([;\t\r\n]"*)('*)(?=[=+\-@])/g
const INNER_QUOTED = /([;\t\r\n]"*)'('*)(?=[=+\-@])/g
export const escapeFormula = (text: string): string => {
  const inner = text.replace(INNER, "$1'$2")
  return FORMULA.test(text) ? `'${inner}` : inner
}
export const unescapeFormula = (text: string): string =>
  (text.startsWith("'") && FORMULA.test(text) ? text.slice(1) : text).replace(INNER_QUOTED, '$1$2')

const csvField = (text: string): string => (/[",;\t\r\n]|^ | $/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
export const csvLine = (cells: readonly string[]): string => cells.map((c) => csvField(escapeFormula(c))).join(',') + '\r\n'

const ankiField = (text: string): string => (/["\t\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)

type CardOut = { id: string; prompt: CardPrompt; answer: CardAnswer; track: string; mode: string; collection: string }

async function* cardPages(tx: Transaction): AsyncGenerator<CardOut[]> {
  const query = `
    SELECT c.rowid AS _at, c.id, c.prompt, c.answer, c.mode, n.track, coalesce((
      SELECT col.title FROM collection_notes cn JOIN collections col ON col.id = cn.collection_id
      WHERE cn.note_id = c.note_id ORDER BY col.position, col.id LIMIT 1
    ), '') AS collection
    FROM cards c JOIN notes n ON n.id = c.note_id
    WHERE c.rowid > ? AND c.deleted_at IS NULL AND n.deleted_at IS NULL ORDER BY c.rowid LIMIT ${PAGE}`
  for await (const rows of pages(tx, query)) {
    yield rows.map((r) => ({
      id: String(r.id),
      prompt: CardPrompt.parse(JSON.parse(String(r.prompt))),
      answer: CardAnswer.parse(JSON.parse(String(r.answer))),
      track: String(r.track),
      mode: String(r.mode),
      collection: String(r.collection),
    }))
  }
}

async function* csv(tx: Transaction): AsyncGenerator<string> {
  // The byte order mark tells a spreadsheet that this is UTF-8.
  yield '\uFEFF' + csvLine(['front', 'back', 'instruction', 'cue', 'gloss', 'track', 'mode', 'collection'])
  for await (const cards of cardPages(tx))
    yield cards
      .map((c) =>
        csvLine([c.prompt.text, c.answer.display, c.prompt.instruction, c.prompt.cue ?? '', c.prompt.gloss ?? c.prompt.picture?.alt ?? '', c.track, c.mode, c.collection]),
      )
      .join('')
}

async function* anki(tx: Transaction): AsyncGenerator<string> {
  yield '#separator:tab\n#html:false\n#guid column:1\n#columns:guid\tfront\tback\n'
  for await (const cards of cardPages(tx))
    yield cards
      .map((c) => {
        const { text, cue, picture, turns } = c.prompt
        const said = turns?.map((t) => `${t.who === 'you' ? 'You' : 'They'}: ${t.standard}`).join(' / ')
        // The file holds text only, so a picture is told in words. A conversation comes with what was said before.
        const front = [said && `[${said}]`, text, cue && `(${cue})`, picture && `[picture: ${picture.alt}]`].filter(Boolean).join(' ')
        return [c.id, front, c.answer.display].map(ankiField).join('\t') + '\n'
      })
      .join('')
}

const WRITERS: Record<ExportFormat, (tx: Transaction) => AsyncGenerator<string>> = { json, markdown, csv, anki }

export async function* exportAs(db: Db, format: ExportFormat): AsyncGenerator<string> {
  const client = connect(db.dbFile)
  try {
    const tx = await client.transaction('read')
    try {
      yield* WRITERS[format](tx)
    } finally {
      tx.close()
    }
  } finally {
    client.close()
  }
}
