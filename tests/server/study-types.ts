/** `tsc` fails here if the server functions drift from the contract. */
import type { LibraryApi } from '~/lib/shared/library'
import type { MemoryApi } from '~/lib/shared/memory'
import type { StudyApi } from '~/lib/shared/study-api'
import type { TransferApi } from '~/lib/shared/transfer'
import * as library from '~/server/library'
import * as memory from '~/server/memory'
import * as study from '~/server/study'
import * as transfer from '~/server/transfer'

export const impl: StudyApi = study
export const libraryImpl: LibraryApi = library
export const memoryImpl: MemoryApi = memory
export const transferImpl: TransferApi = transfer
