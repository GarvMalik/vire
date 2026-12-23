/** The one place that decides where speech comes from. */
import * as impl from '~/server/audio'
import type { AudioApi } from '~/lib/shared/audio'

export const audioApi: AudioApi = impl
