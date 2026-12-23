/** The one place that decides where the state of access comes from. */
import * as impl from '~/server/access'
import type { AccessApi } from '~/lib/shared/access'

export const accessApi: AccessApi = impl
