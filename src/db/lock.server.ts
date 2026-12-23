/** One running instance per data folder. A lock left by a dead process is taken over. */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DataError } from './errors.server'

const held = new Set<string>()
// One listener for the process, however many folders are opened.
process.once('exit', () => {
  for (const file of held) rmSync(file, { force: true })
})

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function acquireLock(dir: string): () => void {
  mkdirSync(dir, { recursive: true })
  const file = join(resolve(dir), 'vire.lock')
  const busy = (owner: string) =>
    new DataError(`Vire is already running on this data folder (process ${owner}): ${dir}. Stop the other one, then try again.`)
  if (held.has(file)) throw busy(String(process.pid))

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      writeFileSync(file, String(process.pid), { flag: 'wx' })
      held.add(file)
      return () => {
        if (held.delete(file)) rmSync(file, { force: true })
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    try {
      const owner = Number(readFileSync(file, 'utf8').trim())
      // Our own id without an entry in `held` means an earlier process had the same number.
      if (Number.isInteger(owner) && owner > 0 && owner !== process.pid && isAlive(owner)) throw busy(String(owner))
      // Renaming first means that of two newcomers only one removes the stale file.
      const stale = `${file}.stale-${process.pid}`
      renameSync(file, stale)
      rmSync(stale, { force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  throw busy('unknown')
}
