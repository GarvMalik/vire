/** Client handle for profile management, verified snapshots, resets, and Recovery Mode. */
import * as impl from '~/server/profiles'
import type { ProfilesApi } from '~/lib/shared/profiles'

export const profilesApi: ProfilesApi = impl
