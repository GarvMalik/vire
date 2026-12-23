import type { FormWarning } from '~/lib/shared/capture'
import { Button } from '../ui/Button'
import { Check, TextArea, TextField } from '../ui/Field'
import { MODE_LABELS } from '../words/format'
import type { EditNote, Manual } from './draft'

function Warnings({ of }: { of: FormWarning[] }) {
  if (of.length === 0) return null
  return (
    <ul className="mt-2 border-l-2 border-ochre pl-3 type-body">
      {of.map((w, i) => (
        <li key={i}>
          {w.where.startsWith('not checked') ? (
            'Not checked: the Finnish analyser is not available.'
          ) : (
            <>
              Check this form: the analyser does not know{' '}
              <span lang="fi" className="cited whitespace-nowrap">
                {w.form}
              </span>{' '}
              ({w.where}).
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

/** One suggested item with its cards. */
export function Suggested({ edit, onChange }: { edit: EditNote; onChange: (edit: EditNote) => void }) {
  const { base } = edit
  const lang = base.track
  return (
    <li className="border-t-2 border-border-strong pt-4">
      <TextField label="Word or title" lang={base.kind === 'concept' ? 'en' : lang} value={edit.lemma} onChange={(e) => onChange({ ...edit, lemma: e.target.value })} />
      <TextField className="mt-3" label="Meaning" lang="en" value={edit.gloss} onChange={(e) => onChange({ ...edit, gloss: e.target.value })} />
      {lang === 'fi' && base.kind !== 'concept' && (
        <TextField className="mt-3" label="Spoken form" lang="fi" value={edit.spoken} onChange={(e) => onChange({ ...edit, spoken: e.target.value })} />
      )}
      {base.detail.nuance && <p className="mt-3 type-body text-ink-muted">{base.detail.nuance.replaceAll('*', '')}</p>}
      <Warnings of={edit.warnings.filter((w) => w.card === null)} />
      <ul className="mt-3">
        {edit.cards.map((card, i) => {
          const original = base.cards[i]
          if (!original) return null
          const set = (part: Partial<EditNote['cards'][number]>) => onChange({ ...edit, cards: edit.cards.map((c, at) => (at === i ? { ...c, ...part } : c)) })
          return (
            <li key={i} className="border-t border-border py-3">
              <Check label={`Add this card: ${MODE_LABELS[original.mode].toLowerCase()} ${i + 1}`} checked={card.ticked} onChange={(e) => set({ ticked: e.target.checked })} />
              <p className="type-data text-ink-muted">{original.prompt.instruction}</p>
              <TextArea className="mt-2" label="Question" lang={original.prompt.lang} value={card.question} onChange={(e) => set({ question: e.target.value })} />
              <TextField className="mt-2" label="Answer" lang={original.answer.lang} value={card.answer} onChange={(e) => set({ answer: e.target.value })} />
              <Warnings of={edit.warnings.filter((w) => w.card === i)} />
            </li>
          )
        })}
      </ul>
    </li>
  )
}

/** Entry by hand. The first two cards are made from the word and its meaning. */
export function ManualFields({ manual: m, onChange }: { manual: Manual; onChange: (manual: Manual) => void }) {
  const set = (part: Partial<Manual>) => onChange({ ...m, ...part })
  const fi = m.track === 'fi'
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-x-6">
        <legend className="type-ui">Language</legend>
        {(['fi', 'en'] as const).map((track) => (
          <label key={track} className="flex min-h-target items-center gap-2 type-body">
            <input type="radio" name="manual-track" className="size-5 accent-fjord" checked={m.track === track} onChange={() => set({ track })} />
            {track === 'fi' ? 'Finnish' : 'English'}
          </label>
        ))}
      </fieldset>
      <TextField label="Word, phrase or title" lang={m.track} value={m.word} onChange={(e) => set({ word: e.target.value })} />
      <TextField label="Meaning" lang="en" value={m.meaning} onChange={(e) => set({ meaning: e.target.value })} />
      {fi && <TextField label="Spoken form" help="Leave empty if you do not know it." lang="fi" value={m.spoken} onChange={(e) => set({ spoken: e.target.value })} />}
      <TextArea label="Notes on use" lang="en" value={m.note} onChange={(e) => set({ note: e.target.value })} />
      <TextField label="Example sentence" lang={m.track} value={m.sentence} onChange={(e) => set({ sentence: e.target.value })} />
      {fi && <TextField label="The sentence as spoken" lang="fi" value={m.sentenceSpoken} onChange={(e) => set({ sentenceSpoken: e.target.value })} />}
      <TextField label="What the sentence means" lang="en" value={m.sentenceMeaning} onChange={(e) => set({ sentenceMeaning: e.target.value })} />
      <fieldset className="border-t border-border-strong pt-3">
        <legend className="type-heading">Cards</legend>
        <Check label="See the word, recall the meaning" checked={m.recognise} onChange={(e) => set({ recognise: e.target.checked })} />
        <Check label="See the meaning, type the word" checked={m.produce} onChange={(e) => set({ produce: e.target.checked })} />
        {m.own.map((own, i) => {
          const change = (part: Partial<typeof own>) => set({ own: m.own.map((o, at) => (at === i ? { ...o, ...part } : o)) })
          return (
            <div key={i} className="mt-3 border-t border-border pt-3">
              <TextArea label={`Question of card ${i + 1}`} help="Three underscores mark a gap: ___" value={own.question} onChange={(e) => change({ question: e.target.value })} />
              <TextField className="mt-2" label={`Answer of card ${i + 1}`} lang={m.track} value={own.answer} onChange={(e) => change({ answer: e.target.value })} />
              <Button onClick={() => set({ own: m.own.filter((_, at) => at !== i) })}>Remove this card</Button>
            </div>
          )
        })}
        {m.own.length < 3 && (
          <Button onClick={() => set({ own: [...m.own, { question: '', answer: '' }] })}>Add a card of your own</Button>
        )}
      </fieldset>
    </div>
  )
}
