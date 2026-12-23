/** The one place that decides where study data comes from. */
import * as impl from '~/server/study'
import type { StudyApi } from '~/lib/shared/study-api'

export const studyApi: StudyApi = impl
