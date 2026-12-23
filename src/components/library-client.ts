/** The one place that decides where chapters and words come from. */
import * as impl from '~/server/library'
import type { LibraryApi } from '~/lib/shared/library'

export const libraryApi: LibraryApi = impl
