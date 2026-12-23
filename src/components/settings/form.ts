/** Reads the settings form, or says which field is wrong. */
import { Settings } from '~/lib/shared/scheduling'

export type SettingsFields = {
  theme: string
  newFi: string
  newEn: string
  singleKeys: boolean
  regional: boolean
}

export const fieldsOf = (s: Settings): SettingsFields => ({
  theme: s.theme,
  newFi: String(s.newPerDay.fi),
  newEn: String(s.newPerDay.en),
  singleKeys: s.singleKeyShortcuts,
  regional: s.regionalNotes,
})

const number = (text: string) => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')))

/** The typed retention, or null if it is not a number within the limits of REQ-003. */
export function readRetention(text: string): number | null {
  const parsed = Settings.shape.desiredRetention.safeParse(number(text))
  return parsed.success ? parsed.data : null
}

export function readSettings(fields: SettingsFields, current: Settings): { ok: true; data: Settings } | { ok: false; message: string } {
  const parsed = Settings.safeParse({
    ...current,
    theme: fields.theme,
    newPerDay: { fi: number(fields.newFi), en: number(fields.newEn) },
    singleKeyShortcuts: fields.singleKeys,
    regionalNotes: fields.regional,
  })
  if (parsed.success) return { ok: true, data: parsed.data }
  return { ok: false, message: 'New cards a day must be a whole number from 0 to 100.' }
}
