/** `tsc` fails here if the server functions drift from the contract. */
import type { StudyApi } from '~/lib/shared/study-api'
import * as study from '~/server/study'

export const impl: StudyApi = study
