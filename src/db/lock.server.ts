/**
 * One running instance per data folder. The lock is an open transaction on an empty SQLite file: the
 * system lets go of it when the process ends, however it ends, so there is never a stale one to judge.
 */
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DataError, explain, UntouchedError } from './errors.server'

const SQLITE_BUSY = 5
/** The open locks by file. Kept here, because one that nothing refers to is closed, and so released, when memory is cleaned up. */
const held = new Map<string, DatabaseSync>()
// One listener for the process, however many folders are opened.
process.once('exit', () => {
  for (const file of held.keys()) rmSync(file, { force: true })
})

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const read = (file: string): string => {
  try {
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

/** Not allowed, or not possible, to write there: as Node says it, and as SQLite does (READONLY, CANTOPEN). */
const isUnwritable = (error: unknown): boolean => {
  const { code, errcode } = error as { code?: unknown; errcode?: unknown }
  return code === 'EACCES' || code === 'EPERM' || code === 'EROFS' || errcode === 8 || errcode === 14
}

/** Other users of this Mac have no business in the folder, also not in one from before this rule. What the user may do there stays as it is. */
function closeToOthers(dir: string) {
  try {
    const mode = statSync(dir).mode & 0o777
    if (mode & 0o077) chmodSync(dir, mode & 0o700)
  } catch {
    // A folder that belongs to somebody else. Whether it can be used shows below.
  }
}

export function acquireLock(dir: string): () => void {
  // Names the owner for the message, and keeps out versions of Vire from before lock.db.
  const file = join(resolve(dir), 'vire.lock')
  const busy = (owner: string) =>
    new DataError(`Vire is already running on this data folder (process ${owner || 'unknown'}): ${dir}. Stop the other one, then try again.`)
  if (held.has(file)) throw busy(String(process.pid))

  let lock: DatabaseSync | undefined
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    closeToOthers(dir)
    // Newcomers that start together get in each other's way for a moment. Without a wait, all of them could give up.
    lock = new DatabaseSync(join(resolve(dir), 'lock.db'), { timeout: 250 })
    lock.exec('BEGIN EXCLUSIVE')
    // `+` marks an owner that also holds lock.db. As that is ours now, such an owner is gone, whoever has its number today.
    const owner = read(file)
    const pid = Number(owner)
    if (!owner.startsWith('+') && Number.isInteger(pid) && pid > 0 && pid !== process.pid && isAlive(pid)) throw busy(owner)
    writeFileSync(file, `+${process.pid}`)
  } catch (error) {
    lock?.close()
    if ((error as { errcode?: unknown }).errcode === SQLITE_BUSY) throw busy(read(file).replace('+', ''))
    if (isUnwritable(error)) throw new UntouchedError(`Vire may not write to its data folder: ${dir}. Your data is as it was. Allow writing there, then try again.`)
    throw explain(error)
  }
  const mine = lock
  let released = false
  held.set(file, mine)
  return () => {
    if (released) return
    released = true
    held.delete(file)
    rmSync(file, { force: true })
    mine.close()
  }
}
