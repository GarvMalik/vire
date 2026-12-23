/** What `speak` does apart from the transport, so that it can be tested directly. */
import { recordAudio } from '~/db/capture-service.server'
import { speak as record, type SpeakOptions } from '~/lib/audio/speak.server'
import { SpeakInput } from '~/lib/shared/audio'
import { fail, ok } from '~/lib/shared/result'
import { withDb } from './db.server'
import { handle } from './server-fn.server'

/** The row is a record of what was made. Playback needs only the file. */
const onRecorded: NonNullable<SpeakOptions['onRecorded']> = async (recording) => {
  await withDb(async (db, now) => {
    await recordAudio(db, { ...recording, createdAt: now })
    return ok(null)
  })
}

export const speak = handle('speak', SpeakInput, async (input) => {
  const view = await record(input, { onRecorded })
  return view ? ok(view) : fail('invalid', 'There is nothing to say in that text.')
})
