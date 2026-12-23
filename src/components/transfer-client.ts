/** The one place that decides where import, restore and backups go. */
import * as impl from '~/server/transfer'
import type { TransferApi } from '~/lib/shared/transfer'

export const transferApi: TransferApi = impl
