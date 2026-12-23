/** Reads the settings form, or says which field is wrong. */
import { Settings } from '~/lib/shared/scheduling'

export type SettingsFields = {
  theme: string
  newFi: string
  newEn: string
  retention: string
  singleKeys: boolean
  regional: boolean
}

export const fieldsOf = (s: Settings): SettingsFields => ({
  theme: s.theme,
  newFi: String(s.newPerDay.fi),
  newEn: String(s.newPerDay.en),
  retention: String(s.desiredRetention),
  singleKeys: s.singleKeyShortcuts,
  regional: s.regionalNotes,
})

export function readSettings(fields: SettingsFields, current: Settings): { ok: true; data: Settings } | { ok: false; message: string } {
  const number = (text: string) => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')))
  const parsed = Settings.safeParse({
    ...current,
    theme: fields.theme,
    newPerDay: { fi: number(fields.newFi), en: number(fields.newEn) },
    desiredRetention: number(fields.retention),
    singleKeyShortcuts: fields.singleKeys,
    regionalNotes: fields.regional,
  })
  if (parsed.success) return { ok: true, data: parsed.data }
  const at = parsed.error.issues[0]?.path[0]
  return { ok: false, message: at === 'desiredRetention' ? 'Desired retention must be a number from 0.75 to 0.96.' : 'New cards a day must be a whole number from 0 to 100.' }
}
