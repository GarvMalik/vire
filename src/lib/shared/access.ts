import type { Result } from './result'

/** Whether Vire can be opened from another device, and at which address (REQ-028). `devices`: how many are signed in, this one with them. */
export type AccessView = { host: string | null; devices: number }

export interface AccessApi {
  getAccess(): Promise<Result<AccessView>>
}

/** What the sign-in page and the panel in the app say about a password that was not taken. */
export const SIGN_IN_SAID = {
  wrong: 'That is not the password.',
  wait: 'Too many wrong passwords. Wait 15 minutes, then try again. Devices that are signed in still work.',
} as const

/** The gate's whole answer to a request without a session. The client knows by these words that nothing was done. */
export const NOT_SIGNED_IN = 'Sign in first'
