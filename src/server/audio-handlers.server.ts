/** What `speak` does apart from the transport, so that it can be tested directly. */
import { pruneAudioAssets, recordAudio } from '~/db/capture-service.server'
import * as repo from '~/db/repo.server'
import { audioDir } from '~/lib/audio/cache.server'
import { speak as record, type SpeakOptions } from '~/lib/audio/speak.server'
import { SpeakInput } from '~/lib/shared/audio'
import { DEFAULT_SETTINGS } from '~/lib/shared/scheduling'
import { fail, ok } from '~/lib/shared/result'
import { withDb } from './db.server'
import { handle } from './server-fn.server'

/** The row is a record of what was made. Playback needs only the file. */
const onRecorded: NonNullable<SpeakOptions['onRecorded']> = async (recording) => {
  await withDb(async (db, now) => {
    await recordAudio(db, { ...recording, createdAt: now })
    await pruneAudioAssets(db, audioDir())
    return ok(null)
  })
}

export const speak = handle('speak', SpeakInput, async (input) => {
  const settingsResult = await withDb(async (db) => ok(await repo.readSettings(db.orm)))
  const prefs = settingsResult.ok ? settingsResult.data : DEFAULT_SETTINGS
  const view = await record(input, {
    finnishVoice: prefs.finnishVoice,
    elevenLabsModel: prefs.elevenLabsModel,
    onRecorded,
  })
  return view ? ok(view) : fail('invalid', 'There is nothing to say in that text.')
})
