/** Which folder holds the data, by VIRE_MODE. Only live mode may open the real one (REQ-019). */
import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'

export type Mode = 'live' | 'dev' | 'test'

export const liveDataDir = (): string => join(homedir(), 'Library', 'Application Support', 'Vire')

export function modeFromEnv(value: string | undefined = process.env.VIRE_MODE): Mode {
  if (value === undefined || value === '') return 'dev'
  if (value === 'live' || value === 'dev' || value === 'test') return value
  throw new Error(`Unknown VIRE_MODE "${value}". Use live, dev or test.`)
}

/** Follows symlinks as far as the path exists, so that a link cannot hide the real folder. */
function canonical(path: string): string {
  const full = resolve(path)
  try {
    return realpathSync.native(full)
  } catch {
    const parent = dirname(full)
    return parent === full ? full : join(canonical(parent), basename(full))
  }
}

/** The Mac's file system ignores case, so the comparison does too. */
function isInside(path: string, folder: string): boolean {
  const p = canonical(path).toLowerCase()
  const f = canonical(folder).toLowerCase()
  return p === f || p.startsWith(f + sep)
}

export function resolveDataDir(mode: Mode, explicit?: string): string {
  const given = explicit ?? (process.env.VIRE_DATA_DIR || undefined)
  // A script that passes a variable it never set would otherwise fill a folder of that name in the repository.
  if (given === 'undefined' || given === 'null') throw new Error(`VIRE_DATA_DIR is "${given}", which is no folder.`)
  if (mode === 'live') return resolve(given ?? liveDataDir())
  if (mode === 'test' && given === undefined) throw new Error('Test mode needs VIRE_DATA_DIR or an explicit data folder.')
  const dir = resolve(given ?? '.data-dev')
  if (isInside(dir, liveDataDir())) throw new Error(`${mode} mode must not open the real data folder: ${dir}`)
  return dir
}
