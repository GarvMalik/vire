/** `tsx src/db/cli.ts <migrate|backup|list|restore <file> [--yes]|seed>`. `list` and `restore` take `--profile=<id>`. */
import { backupPath, DEFAULT_PROFILE_ID, listBackups, recoverRestore, restoreFiles, reviewsNewerThan } from './backup.server'
import { modeFromEnv, resolveDataDir } from './datadir.server'
import { acquireLock } from './lock.server'
import { migrationsFolder } from './migrate.server'
import { openDatabase } from './open.server'
import { findProfile, resolveProfileDbPath } from './profiles.server'
import { loadStarter } from './starter.server'

const USAGE = 'Usage: cli.ts migrate | backup | list [--profile=<id>] | restore <file> [--profile=<id>] [--yes] | seed'

async function main(args: string[]): Promise<void> {
  const [command, file] = args.filter((a) => !a.startsWith('--'))
  const mode = modeFromEnv()
  const now = Date.now()
  // Only the app and restore may open the real data (REQ-019). Listing reads the backup files only.
  if (mode === 'live' && command !== 'restore' && command !== 'list')
    throw new Error('Only the app itself and the restore command may open the real data folder.')
  const dir = resolveDataDir(mode)
  /** The profile whose copies are meant: the one in use, unless another is named. */
  const profile = () => {
    const found = findProfile(dir, args.find((a) => a.startsWith('--profile='))?.slice('--profile='.length))
    if (found.id !== DEFAULT_PROFILE_ID) console.log(`Profile: ${found.name}`)
    return { profileId: found.id, dbFile: resolveProfileDbPath(dir, found) }
  }

  switch (command ?? '') {
    case 'list':
      for (const b of await listBackups(dir, profile())) {
        const newest = b.newestReview === null ? 'no reviews' : `newest ${new Date(b.newestReview).toLocaleString()}`
        console.log(`${b.name}  ${b.reviews} reviews, ${newest}`)
      }
      return
    case 'restore': {
      if (!file) throw new Error(USAGE)
      const release = acquireLock(dir)
      try {
        // Finish with an interrupted restore first, so that the count below is of the real database.
        const whose = profile()
        recoverRestore(dir, whose)
        const newer = await reviewsNewerThan(dir, file, whose)
        console.log(
          newer === null
            ? 'The current database cannot be read, so newer reviews cannot be counted.'
            : `${newer} reviews are newer than ${backupPath(dir, file, whose)} and would no longer be in the database.`,
        )
        if (!args.includes('--yes')) {
          console.log('Nothing was changed. Add --yes to restore.')
          return
        }
        await restoreFiles(dir, file, migrationsFolder(), now, whose)
        console.log('Restored. The replaced files are in the backups folder.')
      } finally {
        release()
      }
      return
    }
    case 'migrate':
    case 'backup':
    case 'seed': {
      const db = await openDatabase({ mode, now })
      try {
        if (command === 'migrate') console.log(`Database is up to date in ${db.dir}`)
        else if (command === 'backup') console.log(await db.backup({ kind: 'change', reason: 'manual' }, now))
        else console.log(`Added ${await loadStarter(db, now)} starter notes.`)
      } finally {
        await db.close()
      }
      return
    }
    default:
      throw new Error(USAGE)
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Failed.')
  process.exitCode = 1
})
