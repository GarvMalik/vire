/** `pnpm phone [on <address> | off | sign-out]` (REQ-028). It touches `access.json` in the data folder and nothing else. */
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { modeFromEnv, resolveDataDir } from '~/db/datadir.server'
import { deviceCount, MAX_PASSWORD, MIN_PASSWORD, OutsideHost, readAccess, signOut, turnOff, turnOn } from './access.server'

const USAGE = `Usage:
  pnpm phone                  says whether other devices can open Vire
  pnpm phone on <address>     lets them, at the address that Tailscale gives this Mac, with a password
  pnpm phone off              no other device can open Vire, and no password is asked
  pnpm phone sign-out         signs every device out`

/** What is typed is not shown. */
async function askTwice(): Promise<string> {
  const hidden = new Writable({ write: (_chunk, _encoding, done) => done() })
  const lines = createInterface({ input: process.stdin, output: hidden, terminal: Boolean(process.stdin.isTTY) })
  lines.on('SIGINT', () => {
    console.log('\nNothing was changed.')
    process.exit(130)
  })
  const typed = lines[Symbol.asyncIterator]()
  const ask = async (question: string) => {
    process.stdout.write(question)
    const { value, done } = await typed.next()
    process.stdout.write('\n')
    return done ? '' : String(value)
  }
  try {
    const first = await ask(`New password, at least ${MIN_PASSWORD} characters (it is not shown while you type): `)
    if (first.length < MIN_PASSWORD || first.length > MAX_PASSWORD) throw new Error(`The password needs ${MIN_PASSWORD} to ${MAX_PASSWORD} characters. Nothing was changed.`)
    if ((await ask('The same again: ')) !== first) throw new Error('The two were not the same. Nothing was changed.')
    return first
  } finally {
    lines.close()
  }
}

/** The app may be writing a session at the same moment, and would put the old state back. So it is looked at again. */
async function make(change: () => void | Promise<void>, holds: () => boolean) {
  for (let i = 0; i < 3; i++) {
    await change()
    await new Promise((done) => setTimeout(done, 300))
    if (holds()) return
  }
  throw new Error('The app kept changing access.json. Stop Vire, then run this again.')
}

async function main([command, address, ...rest]: string[]): Promise<void> {
  const dir = resolveDataDir(modeFromEnv())
  if (rest.length > 0) throw new Error(USAGE)
  switch (command) {
    case undefined: {
      const access = readAccess(dir)
      console.log(access ? `On. Vire answers at https://${access.host} and asks for the password. Signed in: ${deviceCount(access, Date.now())}.` : 'Off. Only this Mac can open Vire.')
      return
    }
    case 'on': {
      const host = OutsideHost.safeParse((address ?? '').trim().toLowerCase().replace(/^https:\/\//, '').replace(/[/.]+$/, ''))
      if (!host.success) throw new Error(`${address ? `"${address}" is not an address like mac.example.ts.net.` : 'The address is missing.'}\n\n${USAGE}`)
      const password = await askTwice()
      let made = ''
      await make(
        async () => {
          made = await turnOn(dir, host.data, password)
        },
        () => readAccess(dir)?.password.hash === made,
      )
      console.log(`On. Vire now asks for this password everywhere, on this Mac too, and accepts https://${host.data}.`)
      return
    }
    case 'off':
      await make(
        () => turnOff(dir),
        () => readAccess(dir) === null,
      )
      console.log('Off. Only this Mac can open Vire, without a password. Now stop Tailscale passing requests on, as the README says.')
      return
    case 'sign-out': {
      const before = readAccess(dir)
      if (!before) {
        console.log('Access is off, so no device is signed in.')
        return
      }
      await make(
        () => signOut(dir, null, true),
        () => !readAccess(dir)?.sessions.some((s) => before.sessions.some((old) => old.hash === s.hash)),
      )
      console.log('Every device is signed out.')
      return
    }
    default:
      throw new Error(USAGE)
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof SyntaxError || (error instanceof Error && error.name === 'ZodError') ? 'access.json cannot be read. Run `pnpm phone off`, then turn it on again.' : error instanceof Error ? error.message : 'Failed.')
  process.exitCode = 1
})
