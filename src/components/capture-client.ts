/** The one place that decides where capture goes. */
import * as impl from '~/server/capture'
import type { CaptureApi } from '~/lib/shared/capture'

export const captureApi: CaptureApi = impl
