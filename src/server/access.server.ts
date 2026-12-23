/**
 * Access from other devices (REQ-028): one outside address, a password and the sessions, in
 * `access.json` in the data folder. It is a file of its own because the database goes into backups
 * and exports. No file means that access is off.
 */
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

export const ACCESS_FILE = 'access.json'
export const MIN_PASSWORD = 12
export const MAX_PASSWORD = 200
export const SESSION_MS = 30 * 86_400_000
const MAX_SESSIONS = 20
export const WRONG_LIMIT = 5
export const WRONG_WINDOW_MS = 15 * 60_000

/** 128 MB and about a third of a second for one guess. */
const COST = { N: 2 ** 17, r: 8, p: 1 }
const HASH_BYTES = 32

const hex = (bytes: number) => z.string().regex(new RegExp(`^[0-9a-f]{${bytes * 2}}$`))
/** A name with at least one dot, in lower case: no scheme, port, path or number address. */
export const OutsideHost = z.string().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/)

const Access = z.strictObject({
  version: z.literal(1),
  host: OutsideHost,
  password: z.strictObject({ salt: hex(16), hash: hex(HASH_BYTES), N: z.literal(COST.N), r: z.literal(COST.r), p: z.literal(COST.p) }),
  sessions: z.array(z.strictObject({ hash: hex(32), expiresAt: z.number().int() })).max(MAX_SESSIONS),
})
export type Access = z.infer<typeof Access>

const kept = new Map<string, { stamp: string; access: Access }>()

/** Null when access is off. Throws when the file is there and cannot be read: then nobody may come in. */
export function readAccess(dir: string): Access | null {
  const file = join(dir, ACCESS_FILE)
  const stat = statSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  // Every write makes a new file, so its number changes with its content.
  const stamp = `${stat.ino} ${stat.mtimeMs} ${stat.size}`
  const known = kept.get(file)
  if (known?.stamp === stamp) return known.access
  const access = Access.parse(JSON.parse(readFileSync(file, 'utf8')))
  kept.set(file, { stamp, access })
  return access
}

function write(dir: string, access: Access) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, ACCESS_FILE)
  const next = `${file}.${randomBytes(6).toString('hex')}.tmp`
  writeFileSync(next, JSON.stringify(Access.parse(access)), { mode: 0o600, flag: 'wx' })
  chmodSync(next, 0o600)
  renameSync(next, file)
}

const derive = (password: string, salt: Buffer, cost: { N: number; r: number; p: number }): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    // Two ways of typing one letter give one password: a phone and a Mac can differ in this.
    scrypt(password.normalize('NFC'), salt, HASH_BYTES, { N: cost.N, r: cost.r, p: cost.p, maxmem: 256 * cost.N * cost.r }, (error, key) => (error ? reject(error) : resolve(key)))
  })

/** Sets the address and a new password, and signs every device out. Returns the hash it wrote, to tell this password from another. */
export async function turnOn(dir: string, host: string, password: string): Promise<string> {
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw new Error(`The password needs ${MIN_PASSWORD} to ${MAX_PASSWORD} characters.`)
  const salt = randomBytes(16)
  const hash = await derive(password, salt, COST)
  write(dir, { version: 1, host: OutsideHost.parse(host), password: { salt: salt.toString('hex'), hash: hash.toString('hex'), ...COST }, sessions: [] })
  return hash.toString('hex')
}

export function turnOff(dir: string): void {
  rmSync(join(dir, ACCESS_FILE), { force: true })
}

const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const alive = (access: Access, now: number) => access.sessions.filter((s) => s.expiresAt > now)

export const isSignedIn = (access: Access, token: string | null, now: number): boolean =>
  token !== null && alive(access, now).some((s) => s.hash === digest(token))

export const deviceCount = (access: Access, now: number): number => alive(access, now).length

/** Ends the session of `token`, or every one of them. */
export function signOut(dir: string, token: string | null, all: boolean): void {
  const access = readAccess(dir)
  if (!access || (!all && token === null)) return
  const gone = token === null ? '' : digest(token)
  write(dir, { ...access, sessions: all ? [] : access.sessions.filter((s) => s.hash !== gone) })
}

/** Wrong passwords of the last while, in memory. One user has one count, wherever the guesses come from. */
let wrong: number[] = []
/** The hash they were guesses at. A new password, which only the command can set, starts a new count. */
let wrongAt = ''
let turn: Promise<unknown> = Promise.resolve()

export const forgetWrongPasswords = () => {
  wrong = []
}

export type SignIn = { ok: true; token: string } | { ok: false; why: 'wrong' | 'wait' }

/**
 * One at a time: each needs 128 MB, and guesses sent together must not all slip in before the first is
 * counted. `clock` is read when the turn comes. A time taken earlier could be older than the last wrong
 * guess, and a stranger who holds requests back could use that to wipe the count.
 * `where` begins the token, so that one made for one address is worth nothing at the other.
 */
export function signIn(dir: string, password: string, clock: () => number, where: string): Promise<SignIn> {
  const run = turn.then(async (): Promise<SignIn> => {
    const access = readAccess(dir)
    if (!access) return { ok: false, why: 'wrong' }
    const now = clock()
    const { salt, hash, ...cost } = access.password
    if (wrongAt !== hash) wrong = []
    wrongAt = hash
    wrong = wrong.filter((at) => at > now - WRONG_WINDOW_MS)
    if (wrong.length >= WRONG_LIMIT) return { ok: false, why: 'wait' }
    const given = password.length > MAX_PASSWORD ? null : await derive(password, Buffer.from(salt, 'hex'), cost)
    if (!given || !timingSafeEqual(given, Buffer.from(hash, 'hex'))) {
      wrong.push(now)
      return { ok: false, why: 'wrong' }
    }
    // The password may have been changed while this was being worked out.
    const current = readAccess(dir)
    if (current?.password.hash !== hash) return { ok: false, why: 'wrong' }
    wrong = []
    const token = `${where}.${randomBytes(32).toString('base64url')}`
    write(dir, { ...current, sessions: [...alive(current, now), { hash: digest(token), expiresAt: now + SESSION_MS }].slice(-MAX_SESSIONS) })
    return { ok: true, token }
  })
  turn = run.catch(() => undefined)
  return run
}
