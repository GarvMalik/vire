/**
 * Makes a page for someone who speaks the language (R7.2.4): the items that no person has read, each with
 * room for "right" or a correction. It is one file that works without the app and sends nothing anywhere.
 *
 *   pnpm exec tsx scripts/reading-sheet.ts [--unread] [--en] [--out file.html] [part of a file name ...]
 *
 * `--unread` leaves out what an early AI reader has passed. The answers come back as a text file, whose
 * first part goes into curriculum/reading-log.txt as it is.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readContent } from '../src/content/read.server'
import { splitForms, type Example } from '../src/lib/shared/card'
import type { Chapter, ContentNote } from '../src/lib/shared/content'
import type { Exercise } from '../src/lib/shared/practice'
import { sentenceOf } from '../src/lib/finnish/build'
import { parseReadingLog, readersOf, type ReadingLog } from './reading-log'

export type SheetItem = { file: string; slug: string; note: ContentNote } | { file: string; slug: string; exercise: Exercise }

const escape = (text: string) => text.replace(/[&<>"]/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c)
const marked = (text: string) => splitForms(text).map((p) => (p.form ? `<em>${escape(p.text)}</em>` : escape(p.text))).join('')
const row = (label: string, value: string | null) => (value ? `<p><span class="label">${label}</span> ${value}</p>` : '')

/** One item to judge. `name` is what its two choices share, and no other item's. */
const article = (file: string, slug: string, title: string, name: string, inside: string) => `<article data-file="${escape(file)}" data-slug="${escape(slug)}" data-lemma="${escape(title)}">
<h2>${escape(title)}</h2>
${inside}
<fieldset><legend>Is it right and natural?</legend><label><input type="radio" name="${escape(name)}" value="right"> Right</label> <label><input type="radio" name="${escape(name)}" value="wrong"> Needs a change</label>
<label class="change">What should it be?<textarea rows="2"></textarea></label></fieldset></article>`

/** A sentence of a chapter's exercises (REQ-035): what it says, what else is right, and what is marked as wrong. */
function sentence(file: string, slug: string, exercise: Exercise): string {
  const list = (lines: string[]) => `<ul>${lines.map((l) => `<li>${l}</li>`).join('')}</ul>`
  const wrongs = (reject: { text: string; reason: string }[]) => reject.map((r) => `<b>${escape(r.text)}</b>: ${marked(r.reason)}`)
  const part = (label: string, lines: string[]) => (lines.length > 0 ? `<p class="label">${label}</p>${list(lines)}` : '')
  if (exercise.kind !== 'build') {
    const { prompt, answer } = exercise
    const said = (form: string) => `<b>${escape(prompt.text.replace('___', form))}</b>`
    return article(file, slug, answer.examples[0]?.standard ?? prompt.text, `${file} ${slug}`,
      `${row('Meaning', prompt.gloss && escape(prompt.gloss))}${part('Also accepted', answer.accept.slice(1).map(said))}${row('Rule', answer.note && marked(answer.note.text))}${part('Marked as wrong', wrongs(answer.reject))}`)
  }
  const { pieces, orders, otherwise = [], gloss, rule } = exercise
  const others = pieces.flatMap((p) => (p.form?.accept.slice(1) ?? []).map((form) => `<b>${escape(form)}</b> for ${escape(p.text)}`))
  return article(file, slug, sentenceOf(exercise), `${file} ${slug}`,
    `${row('Meaning', escape(gloss))}${part('Also accepted', [...orders.slice(1).map((order) => `<b>${escape(sentenceOf(exercise, order))}</b>`), ...others])}${part('Says something else', otherwise.map((o) => `<b>${escape(sentenceOf(exercise, o.order))}</b>: ${marked(o.reason)}`))}${row('Rule', marked(rule.text))}${part('Marked as wrong', wrongs(pieces.flatMap((p) => p.form?.reject ?? [])))}`)
}

function item(entry: SheetItem): string {
  if ('exercise' in entry) return sentence(entry.file, entry.slug, entry.exercise)
  const { file, slug, note } = entry
  const { detail } = note
  const line = (e: Example) => `<li>${[e.standard, e.spoken, e.regional].filter((t) => t !== null).map((t) => `<b>${escape(t)}</b>`).join('<br>')}${e.gloss ? `<br>${escape(e.gloss)}` : ''}</li>`
  const cards = note.cards.map(({ mode, prompt, answer }) => {
    const wrong = answer.reject.map((r) => `<li><b>${escape(r.text)}</b>: ${marked(r.reason)}</li>`).join('')
    return `<li><p><b>${escape(prompt.text)}</b>${prompt.cue ? ` (${escape(prompt.cue)})` : ''}${prompt.picture ? ` [picture: ${escape(prompt.picture.alt)}]` : ''}${prompt.audio ? ` [audio: ${escape(prompt.audio)}]` : ''} → <b>${answer.accept.length > 0 ? answer.accept.map(escape).join(' / ') : escape(answer.display)}</b> <span class="label">${mode}</span></p>${prompt.options ? `<p>${prompt.options.map(escape).join(', ')}</p>` : ''}${prompt.turns ? `<ul>${answer.examples.map(line).join('')}</ul>` : ''}${answer.note ? `<p>${marked(answer.note.text)}</p>` : ''}${wrong ? `<p class="label">Marked as wrong</p><ul>${wrong}</ul>` : ''}</li>`
  })
  const examples = detail.examples.map(line)
  // A conversation is read as a whole, and then each good answer to the turn that is left open.
  const talk = detail.dialogue ? `<ol>${detail.dialogue.map(line).join('')}</ol>` : ''
  return article(file, slug, note.lemma, note.key, `${row('Meaning', note.gloss && marked(note.gloss))}${row('Spoken', detail.spoken && detail.spoken !== note.lemma ? `<b>${escape(detail.spoken)}</b>` : null)}${row('Forms', detail.forms.map((f) => `${escape(f.label)} <b>${escape(f.form)}</b>`).join('; '))}${row('Use', detail.nuance && marked(detail.nuance))}${row('Our question', note.doubt && marked(note.doubt))}
${talk}${examples.length > 0 ? `<ul>${examples.join('')}</ul>` : ''}<details><summary>Exercises (${cards.length})</summary><ol>${cards.join('')}</ol></details>`)
}

export function readingSheet(items: SheetItem[], track: 'fi' | 'en'): string {
  const guide =
    track === 'fi'
      ? `<p lang="fi">Kiitos, että luet! Valitse ”Right”, jos suomi on oikein ja luonnollista ja englanninkielinen selitys sopii siihen. Jos jokin on pielessä, valitse ”Needs a change” ja kirjoita, miten sen pitäisi olla. Puhekieliset muodot ovat tarkoituksella puhekieltä. Voit lopettaa milloin vain: vastaukset pysyvät tällä laitteella. Paina lopuksi ”Save my answers” ja lähetä tiedosto takaisin.</p>`
      : ''
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Reading sheet</title>
<style>body{font:18px/1.5 system-ui,sans-serif;max-width:44rem;margin:0 auto;padding:1rem;color:#1b2430;background:#fbfaf7}h2{margin:0 0 .25rem;font-size:1.35rem}p{margin:.25rem 0}article{border-top:1px solid #888;padding:1.25rem 0}.label{color:#555;font-size:.85rem}fieldset{border:0;padding:0;margin:.75rem 0 0}legend{font-weight:600}label{margin-right:1rem}input{width:1.2rem;height:1.2rem;vertical-align:middle}.change{display:block;margin:.5rem 0 0}textarea{display:block;width:100%;box-sizing:border-box;font:inherit}button{font:inherit;padding:.6rem 1rem}.bar{position:sticky;top:0;background:#fbfaf7;padding:.5rem 0;border-bottom:1px solid #888}@media print{.bar{display:none}}</style></head>
<body><h1>Reading sheet</h1>${guide}
<p>Choose “Right” if the ${track === 'fi' ? 'Finnish' : 'English'} is correct and natural and the explanation fits. Otherwise choose “Needs a change” and say how it should be. Spoken forms are meant to be spoken language. You can stop at any time: your answers stay on this device. At the end press “Save my answers” and send the file back.</p>
<div class="bar"><button type="button" id="save">Save my answers</button> <span id="count" role="status"></span></div>
${items.map(item).join('\n')}
<script>
const articles = [...document.querySelectorAll('article')], KEY = 'vire-reading-sheet'
let kept = {}
try { kept = JSON.parse(localStorage.getItem(KEY) || '{}') } catch {}
const read = (a) => ({ said: a.querySelector('input:checked')?.value ?? '', change: a.querySelector('textarea').value.trim() })
const id = (a) => a.dataset.file + ' ' + a.dataset.slug
const count = () => { document.getElementById('count').textContent = articles.filter((a) => read(a).said).length + ' of ' + articles.length + ' done' }
for (const a of articles) {
  const was = kept[id(a)]
  if (was) { if (was.said) a.querySelector('input[value=' + was.said + ']').checked = true; a.querySelector('textarea').value = was.change }
  a.addEventListener('input', (e) => {
    if (e.target.matches('textarea') && e.target.value.trim()) a.querySelector('input[value=wrong]').checked = true
    kept[id(a)] = read(a)
    try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch {}
    count()
  })
}
count()
document.getElementById('save').addEventListener('click', () => {
  const now = new Date(), day = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  const right = {}, changes = []
  for (const a of articles) {
    const { said, change } = read(a)
    // Someone who wrote a correction and then chose "Right" still wants it read.
    if (said === 'right' && !change) (right[a.dataset.file] ??= []).push(a.dataset.slug)
    if (said === 'wrong' || change) changes.push(id(a) + ' (' + a.dataset.lemma + '): ' + (said === 'right' ? '(marked as right) ' : '') + (change.replace(/\\s+/g, ' ') || 'needs a change'))
  }
  const text = Object.entries(right).map(([file, slugs]) => day + ' | person | ' + file + ' | only ' + slugs.join(' ')).join('\\n') + '\\n\\nTo change:\\n' + changes.join('\\n') + '\\n'
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  link.download = 'reading-answers-' + day + '.txt'
  link.click()
})
</script></body></html>
`
}

/** Every item and exercise no person has read, in the order of the course's files. */
export function toRead(dir: string, notes: ReadonlyMap<string, ContentNote>, exercises: ReadonlyMap<string, Exercise>, log: ReadingLog, { track, unread }: { track: 'fi' | 'en'; unread: boolean }): SheetItem[] {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.txt') && f !== 'reading-log.txt').sort()
  return files.flatMap((name) => {
    const text = readFileSync(join(dir, name), 'utf8')
    const prefix = (/^prefix: (.*)$/mu.exec(text) ?? /^key: (.*)$/mu.exec(text))?.[1]?.trim() ?? ''
    if (!prefix.startsWith(`${track}.`)) return []
    const file = name.slice(0, -4)
    return [...text.matchAll(/^(?:#|try:|more:|build:)\s*(\S+)/gmu)].flatMap(([, slug = '']): SheetItem[] => {
      const note = notes.get(`${prefix}.${slug}`)
      const readers = readersOf(log, file, slug)
      const exercise = exercises.get(`${prefix}.${slug}`)
      if (exercise) return readers.has('person') ? [] : [{ file, slug, exercise }]
      return !note || readers.has('person') || (unread && note.reviewStatus === 'reviewed') ? [] : [{ file, slug, note }]
    })
  })
}

/** By the key of the chapter and their own name. */
export const exercisesOf = (chapters: readonly Chapter[]) =>
  new Map(chapters.flatMap((c) => c.body.sections.flatMap((s) => (s.exercises ?? []).map((e) => [`${c.key}.${e.slug}`, e] as const))))

function main(args: string[]) {
  const at = args.indexOf('--out')
  const out = resolve(at >= 0 ? (args[at + 1] ?? '') : 'reading-sheet.html')
  const only = args.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1))
  const content = readContent(resolve('src/content')).content
  const notes = new Map([...content.chapters, ...content.packs].flatMap((c) => c.notes).map((n) => [n.key, n]))
  const exercises = exercisesOf(content.chapters)
  const { log, errors } = parseReadingLog(readFileSync('curriculum/reading-log.txt', 'utf8'))
  if (errors.length > 0) throw new Error(errors.join('\n'))
  const track = args.includes('--en') ? 'en' : 'fi'
  const items = toRead(resolve('curriculum'), notes, exercises, log, { track, unread: args.includes('--unread') }).filter((i) => only.length === 0 || only.some((o) => i.file.includes(o)))
  writeFileSync(out, readingSheet(items, track))
  console.log(`${items.length} items in ${out}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2))
