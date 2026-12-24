/** Reads the settings form, or says which field is wrong. */
import { Settings } from '~/lib/shared/scheduling'

export type SettingsFields = {
  theme: string
  newFi: string
  newEn: string
  maximumIntervalDays: string
  finnishVoice: string
  elevenLabsModel: string
  singleKeys: boolean
  regional: boolean
  introduceBeforeTest: boolean
  mixNewPacks: boolean
}

export const fieldsOf = (s: Settings): SettingsFields => ({
  theme: s.theme,
  newFi: String(s.newPerDay.fi),
  newEn: String(s.newPerDay.en),
  maximumIntervalDays: String(s.maximumIntervalDays),
  finnishVoice: s.finnishVoice,
  elevenLabsModel: s.elevenLabsModel,
  singleKeys: s.singleKeyShortcuts,
  regional: s.regionalNotes,
  introduceBeforeTest: s.introduceBeforeTest,
  mixNewPacks: s.mixNewPacks,
})

const number = (text: string) => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')))

export function isSettingsDirty(fields: SettingsFields, saved: Settings): boolean {
  const base = fieldsOf(saved)
  return (
    fields.theme !== base.theme ||
    fields.newFi.trim() !== base.newFi ||
    fields.newEn.trim() !== base.newEn ||
    fields.maximumIntervalDays.trim() !== base.maximumIntervalDays ||
    fields.finnishVoice !== base.finnishVoice ||
    fields.elevenLabsModel !== base.elevenLabsModel ||
    fields.singleKeys !== base.singleKeys ||
    fields.regional !== base.regional ||
    fields.introduceBeforeTest !== base.introduceBeforeTest ||
    fields.mixNewPacks !== base.mixNewPacks
  )
}

/** The typed retention, or null if it is not a number within the limits of REQ-003. */
export function readRetention(text: string): number | null {
  const parsed = Settings.shape.desiredRetention.safeParse(number(text))
  return parsed.success ? parsed.data : null
}

export function readSettings(fields: SettingsFields, current: Settings): { ok: true; data: Settings } | { ok: false; message: string } {
  const maxDays = number(fields.maximumIntervalDays)
  if (!Settings.shape.maximumIntervalDays.safeParse(maxDays).success) {
    return { ok: false, message: 'Maximum interval must be a whole number of days from 30 to 36500.' }
  }
  const parsed = Settings.safeParse({
    ...current,
    theme: fields.theme,
    newPerDay: { fi: number(fields.newFi), en: number(fields.newEn) },
    maximumIntervalDays: maxDays,
    finnishVoice: fields.finnishVoice,
    elevenLabsModel: fields.elevenLabsModel,
    singleKeyShortcuts: fields.singleKeys,
    regionalNotes: fields.regional,
    introduceBeforeTest: fields.introduceBeforeTest,
    mixNewPacks: fields.mixNewPacks,
  })
  if (parsed.success) return { ok: true, data: parsed.data }
  return { ok: false, message: 'New cards a day must be a whole number from 0 to 100.' }
}
