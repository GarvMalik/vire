import { useId } from 'react'
import { Select, TextArea, TextField } from '../ui/Field'
import type { CardFields as Fields } from './forms'

/** The fields of one card, held by the wizard so that a suggestion can fill them. */
export function CardFields({ fields, lang, promptLang, onChange, modes = false }: { fields: Fields; lang: string; promptLang: string; onChange: (next: Fields) => void; modes?: boolean }) {
  const set = (name: keyof Fields) => (event: { target: { value: string } }) => onChange({ ...fields, [name]: event.target.value })
  const mode = useId()
  return (
    <div className="flex flex-col gap-4">
      {modes && (
        <div>
          <label htmlFor={mode} className="mb-1 block type-ui">
            How it is answered
          </label>
          <Select id={mode} value={fields.mode} onChange={set('mode')}>
            <option value="flip">Recall, then reveal</option>
            <option value="typed">Type the missing part</option>
          </Select>
        </div>
      )}
      <TextField label="Instruction" lang="en" value={fields.instruction} onChange={set('instruction')} />
      <TextArea label="Prompt" lang={promptLang} value={fields.text} onChange={set('text')} help={fields.mode === 'typed' ? 'Three underscores, ___, mark the gap.' : undefined} />
      <TextField label="Cue" lang={promptLang} value={fields.cue} onChange={set('cue')} />
      <TextField label="Gloss" lang="en" value={fields.gloss} onChange={set('gloss')} />
      <TextField label="Answer" lang={lang} value={fields.display} onChange={set('display')} />
      {fields.mode === 'typed' && <TextArea label="Accepted typed answers" lang={lang} value={fields.accept} onChange={set('accept')} help="One to a line." />}
    </div>
  )
}
