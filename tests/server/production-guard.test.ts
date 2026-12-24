/** The guard in the production build. Needs `.output`: run `pnpm build` first. */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { request, type IncomingHttpHeaders } from 'node:http'
import { createRequire } from 'node:module'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const entry = join(process.cwd(), '.output/server/index.mjs')
const built = existsSync(entry)
if (!built) console.warn('Skipping the production guard test: .output is missing. Run `pnpm build` first.')

// Some reads are POST, so that typed text, searches and files never travel in a URL.
const POSTS = [
  'startSession', 'checkAnswer', 'gradeCard', 'undoGrade', 'editCard', 'endSession', 'saveSettings',
  'startContrast', 'startScopedSession', 'buryCard', 'markIntroduced', 'swapCard', 'chooseCause', 'finishRemediation', 'logAudioDrill',
  'startCollection', 'listNotes', 'markDoubt', 'chooseVersion', 'createCollection', 'updateCollection', 'setMembership', 'saveConfusionSet',
  'editNote', 'addCard', 'deleteNote', 'restoreNote', 'deleteCard', 'restoreCard', 'deleteCollection', 'checkExercise',
  'recognise', 'enrich', 'accept', 'discard', 'speak',
  'simulateLoad', 'moveDueDates', 'fitWeights', 'acceptFit', 'useWeights', 'reformulate', 'suggestReformulation', 'setSuspended',
  'previewImport', 'runImport', 'undoImport', 'makeBackup', 'previewRestore', 'restoreBackup',
  'createProfile', 'switchProfile', 'deleteProfile', 'createSnapshot', 'pinSnapshot', 'deleteSnapshot',
  'memoryReset', 'cleanSeedReset', 'enterRecovery', 'exitRecovery', 'promoteSnapshot',
]
const GETS = [
  'getToday', 'getSession', 'getCard', 'getSettings', 'getAudioDrill',
  'listCollections', 'getChapter', 'getPack', 'getNote', 'listDoubtful', 'listConfusionSets', 'listOpen',
  'getMemoryStats', 'getLifetimeMemoryStats', 'getRetentionTable', 'getOptimiser', 'listLeeches', 'getSemiLeechCount', 'listSuspended', 'listBackups', 'listImportBatches',
  'getAccess', 'listProfiles', 'listSnapshots', 'getRecoveryState',
]
const DUMMY_KEY = 'sk-dummy-0123456789-KEY'

/** Name to id, from the server's own manifest. Empty until the interface imports `~/server/study`. */
function serverFunctions(): Map<string, string> {
  const code = readdirSync(join(process.cwd(), '.output/server/_ssr'))
    .map((name) => readFileSync(join(process.cwd(), '.output/server/_ssr', name), 'utf8'))
    .join('\n')
  const entries = code.matchAll(/"([0-9a-f]{64})": \{\s*functionName: "(\w+?)_createServerFn_handler"/g)
  return new Map([...entries].map(([, id = '', name = '']) => [name, id]))
}

/** The serialiser that Start itself uses. It is Start's dependency, not ours. */
async function seroval() {
  const start = realpathSync(join(process.cwd(), 'node_modules/@tanstack/react-start'))
  const core = realpathSync(join(start, '../start-server-core'))
  return (await import(createRequire(join(core, 'package.json')).resolve('seroval'))) as {
    toJSONAsync: (value: unknown) => Promise<unknown>
    fromCrossJSON: (value: unknown, options: { refs: Map<number, unknown> }) => unknown
  }
}

type Reply = { status: number; headers: IncomingHttpHeaders; body: string }

describe.skipIf(!built)('REQ-019 guard in the production build', () => {
  let server: ChildProcess
  let dataDir: string
  let port: number
  const started: { child: ChildProcess; dataDir: string }[] = []

  const launch = async () => {
    const free = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as AddressInfo
        probe.close(() => resolve(port))
      })
    })
    const dir = mkdtempSync(join(tmpdir(), 'vire-guard-'))
    // Vitest's own variables would silence the server's listening line.
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(TEST|VITEST.*)$/.test(name)))
    // Without supplied content there are the starter notes, which can be studied at once.
    const child = spawn(process.execPath, [entry], {
      env: { ...inherited, VIRE_CONTENT_DIR: join(dir, 'no-content'), ANTHROPIC_API_KEY: DUMMY_KEY, NODE_ENV: 'production', VIRE_MODE: 'test', VIRE_DATA_DIR: dir, HOST: '127.0.0.1', PORT: String(free), NITRO_PORT: String(free) },
      stdio: 'pipe',
    })
    started.push({ child, dataDir: dir })
    const output: string[] = []
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', (chunk) => output.push(String(chunk)))
    // Waits for the server's own "listening" line. No polling.
    await new Promise<void>((resolve, reject) => {
      child.stdout?.on('data', (chunk) => String(chunk).includes('Listening') && resolve())
      child.once('exit', (code) => reject(new Error(`server exited with ${code}`)))
    })
    return { child, dataDir: dir, port: free, output }
  }

  /** How the process ended, or `running` if it is still there after five seconds. */
  const ending = (child: ChildProcess) =>
    new Promise<number | string>((resolve) => {
      const timer = setTimeout(() => resolve('running'), 5000)
      child.once('exit', (code, signal) => {
        clearTimeout(timer)
        resolve(code ?? signal ?? 'unknown')
      })
    })

  /** Raw HTTP, because fetch does not let a caller set Host. */
  const send = (path: string, headers: Record<string, string> = {}, method = 'GET', payload?: string, to = port) =>
    new Promise<Reply>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: to, path, method, headers: { host: `127.0.0.1:${to}`, ...headers } }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (body += chunk))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }))
      })
      req.on('error', reject)
      req.end(payload)
    })

  beforeAll(async () => {
    ;({ child: server, dataDir, port } = await launch())
  })

  afterAll(() => {
    for (const { child, dataDir } of started) {
      // SIGKILL, because a server that is stuck would ignore anything gentler.
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      rmSync(dataDir, { recursive: true, force: true })
    }
  })

  const paths = ['/', '/health', '/_serverFn/unknown']

  it('answers a plain request on its own hosts', async () => {
    expect((await send('/health')).status).toBe(200)
    expect((await send('/', { host: `localhost:${port}`, 'sec-fetch-site': 'none' })).status).toBe(200)
  })

  it.each([
    ['a foreign Host', () => ({ host: `evil.test:${port}` })],
    ['a foreign Origin', () => ({ origin: 'http://evil.test' })],
    ['a forged Host with a matching Origin', () => ({ host: 'evil.test', origin: 'http://evil.test', 'sec-fetch-site': 'same-origin' })],
    ['another local port', () => ({ origin: 'http://127.0.0.1:5173', 'sec-fetch-site': 'same-site' })],
    ['a link from another site', () => ({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })],
  ])('refuses %s on pages, routes and functions', async (_, headers) => {
    const replies = await Promise.all(paths.map((path) => send(path, headers())))
    expect(replies.map((r) => r.status)).toEqual([403, 403, 403])
  })

  it('refuses a POST without a same-origin signal, and other methods', async () => {
    const replies = await Promise.all(paths.map((path) => send(path, {}, 'POST')))
    expect(replies.map((r) => r.status)).toEqual([403, 403, 403])
    expect((await send('/health', { 'sec-fetch-site': 'same-origin' }, 'DELETE')).status).toBe(405)
  })

  it('refuses a server function call that says nothing about its origin', async () => {
    expect((await send('/_serverFn/unknown')).status).toBe(403)
  })

  it('sends the security headers, also with a refusal', async () => {
    for (const reply of [await send('/'), await send('/health'), await send('/', { host: 'evil.test' })]) {
      expect(reply.headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin',
        'x-frame-options': 'DENY',
      })
      const csp = reply.headers['content-security-policy']
      expect(csp).toContain("default-src 'self'")
      expect(csp).toContain("frame-ancestors 'none'")
      expect(csp).not.toContain('unsafe-')
    }
  })

  it('puts a fresh nonce on every inline script of the page', async () => {
    const pages = await Promise.all([send('/'), send('/')])
    const nonces = pages.map((page) => {
      const nonce = /script-src 'nonce-([^']+)'/.exec(String(page.headers['content-security-policy']))?.[1]
      expect(nonce).toBeTruthy()
      const scripts = page.body.match(/<script\b[^>]*>/g) ?? []
      expect(scripts.length).toBeGreaterThan(0)
      // src/router.tsx has to pass the nonce to the router, or the browser runs none of these.
      expect(scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`))).toEqual([])
      return nonce
    })
    expect(nonces[0]).not.toBe(nonces[1])
  })

  describe('study server functions', () => {
    const functions = serverFunctions()
    const pathOf = (name: string) => `/_serverFn/${functions.get(name)}`
    const ours = { 'sec-fetch-site': 'same-origin', 'x-tsr-serverfn': 'true' }

    beforeAll(() => {
      if (!functions.size) console.warn('Skipping: the build has no server functions, because nothing imports ~/server/study yet.')
    })

    /** Calls a write function as the client does and returns its `Result`. */
    const call = async <T>(name: string, data?: unknown): Promise<T> => {
      const { toJSONAsync, fromCrossJSON } = await seroval()
      const payload = data === undefined ? undefined : JSON.stringify(await toJSONAsync({ data }))
      const headers = { ...ours, ...(payload && { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) }) }
      const reply = await send(pathOf(name), headers, 'POST', payload)
      expect(reply.status, name).toBe(200)
      const body = fromCrossJSON(JSON.parse(reply.body), { refs: new Map() }) as { result: { ok: boolean; data: T; error?: unknown } }
      expect(body.result.error, name).toBeUndefined()
      return body.result.data
    }

    // A function is in the build once the interface imports it.
    it.skipIf(!functions.size)('are each known to this test', () => {
      expect([...functions.keys()].filter((name) => ![...GETS, ...POSTS].includes(name))).toEqual([])
    })

    it.skipIf(!functions.size).each(POSTS.filter((name) => functions.has(name)))('REQ-019 %s refuses GET and calls from elsewhere', async (name) => {
      expect((await send(pathOf(name), ours)).status).toBe(405)
      expect((await send(pathOf(name), { ...ours, origin: 'http://evil.test' }, 'POST')).status).toBe(403)
      expect((await send(pathOf(name), { 'sec-fetch-site': 'cross-site' }, 'POST')).status).toBe(403)
      expect((await send(pathOf(name), {}, 'POST')).status).toBe(403)
    })

    it.skipIf(!functions.size).each(GETS.filter((name) => functions.has(name)))('REQ-019 %s refuses calls from elsewhere', async (name) => {
      expect((await send(pathOf(name), { ...ours, origin: 'http://evil.test' })).status).toBe(403)
      expect((await send(pathOf(name), { 'sec-fetch-site': 'same-site' })).status).toBe(403)
    })

    // Also proves that libsql's native module and the migrations are in the build.
    it.skipIf(!functions.size)('REQ-001 starts a session, grades a card and takes it back', async () => {
      type View = { sessionId: string; done: number; lastAttemptId: string | null; current: { id: string; version: number } }
      const started = await call<View>('startSession')
      const attemptId = crypto.randomUUID()
      const { id: cardId, version } = started.current
      const grade = { sessionId: started.sessionId, attemptId, cardId, version, grade: 3, durationMs: 1000, answerText: null }
      const graded = await call<View>('gradeCard', grade)
      expect(graded).toMatchObject({ done: 1, lastAttemptId: attemptId })
      const undone = await call<View>('undoGrade', { sessionId: started.sessionId, attemptId })
      expect(undone).toMatchObject({ done: 0, lastAttemptId: null, current: { id: cardId } })
    })

    // Skipped until the interface imports the functions they call.
    it.skipIf(!functions.has('previewImport'))('REQ-014 an import of several megabytes arrives', async () => {
      const text = Array.from({ length: 30_000 }, (_, i) => `sana ${i},word ${i} ${'x'.repeat(100)}`).join('\n')
      const preview = await call<{ add: { notes: number } }>('previewImport', { name: 'big.csv', text, columns: null, track: 'fi' })
      expect(preview.add.notes).toBeGreaterThan(29_000)
    }, 30_000)

    it.skipIf(!functions.has('restoreBackup'))('REQ-020 restores a copy and goes on without a restart', async () => {
      const copies = await call<{ name: string }[]>('makeBackup')
      const name = copies.find((c) => c.name.includes('manual'))?.name
      const { newer } = await call<{ newer: number }>('previewRestore', { name })
      await call('restoreBackup', { name, newer })
      expect(await call<{ sessionId: string }>('startSession')).toHaveProperty('sessionId')
    })
  })

  // A build older than the route cannot serve it. `pnpm build` brings it up to date.
  const stale = built && statSync(entry).mtimeMs < statSync(join(process.cwd(), 'src/routes/export.$format.ts')).mtimeMs
  if (stale) console.warn('Skipping the export download tests: .output is older than the export route.')

  describe.skipIf(stale)('export downloads', () => {
    const path = '/export/json'

    it.each([
      ['a foreign Host', () => ({ host: `evil.test:${port}`, 'sec-fetch-site': 'same-origin' })],
      ['a foreign Origin', () => ({ origin: 'http://evil.test' })],
      ['a link from another site', () => ({ 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })],
      ['another local port', () => ({ 'sec-fetch-site': 'same-site' })],
    ])('REQ-019 %s cannot start one', async (_, headers) => {
      const reply = await send(path, headers())
      expect(reply.status).toBe(403)
      expect(reply.headers['content-disposition']).toBeUndefined()
    })

    it('REQ-014 a click in the app downloads a file that holds no key', async () => {
      for (const format of ['json', 'markdown', 'csv', 'anki']) {
        const reply = await send(`/export/${format}`, { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' })
        expect(reply.status, format).toBe(200)
        expect(reply.headers['content-disposition']).toMatch(/^attachment; filename="vire-\d{4}-\d\d-\d\d\.\w+"$/)
        expect(reply.headers['cache-control']).toBe('no-store')
        expect(reply.headers['x-content-type-options']).toBe('nosniff')
        expect(reply.body).not.toContain(DUMMY_KEY)
      }
    })

    it('REQ-014 REQ-019 the files that help to make an import come only to the app itself', async () => {
      for (const name of ['template', 'instructions']) {
        const reply = await send(`/import-help/${name}`, { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' })
        expect(reply.status, name).toBe(200)
        expect(reply.headers['content-disposition']).toMatch(/^attachment; filename="vire-/)
        expect((await send(`/import-help/${name}`, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })).status).toBe(403)
      }
    })

    it('REQ-019 no client file holds the key', () => {
      const root = join(process.cwd(), '.output/public')
      const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
      expect(files.length).toBeGreaterThan(0)
      expect(files.filter((e) => readFileSync(join(e.parentPath, e.name), 'utf8').includes(DUMMY_KEY))).toEqual([])
    })
  })

  // Last, because it stops the server.
  it('removes the lock file when the server is stopped', async (context) => {
    if (!serverFunctions().size) context.skip('the build never opens the database yet')
    expect(existsSync(join(dataDir, 'vire.lock'))).toBe(true)
    const exited = new Promise((resolve) => server.once('exit', resolve))
    server.kill('SIGTERM')
    await exited
    expect(existsSync(join(dataDir, 'vire.lock'))).toBe(false)
  })

  // The framework logs a call it cannot read, and a parser quotes what it was given (QA-15).
  it('REQ-019 keeps the content of a malformed call out of the log', async (context) => {
    const functions = serverFunctions()
    if (!functions.size) context.skip('no server functions in the build')
    const quiet = await launch()
    const ours = { 'sec-fetch-site': 'same-origin', 'x-tsr-serverfn': 'true' }
    const text = 'salainen muistiinpano'
    const json = { ...ours, 'content-type': 'application/json', 'content-length': String(text.length) }
    const logged = new Promise<void>((resolve) => quiet.child.stderr?.on('data', (d) => String(d).includes('SyntaxError') && resolve()))
    await send(`/_serverFn/${functions.get('gradeCard')}`, json, 'POST', text, quiet.port)
    await send(`/_serverFn/${functions.get('getSession')}?payload=${encodeURIComponent(text)}`, ours, 'GET', undefined, quiet.port)
    await logged
    const exited = ending(quiet.child)
    quiet.child.kill('SIGTERM')
    await exited
    expect(quiet.output.join('')).not.toMatch(/salai|muisti|\n\s+at /)
  }, 15_000)

  // A closed terminal leaves the server without anywhere to write. It must leave, not spin.
  it('exits and unlocks the data folder when its output is gone', async (context) => {
    const functions = serverFunctions()
    if (!functions.size) context.skip('nothing in the build logs a line without server functions')
    const orphan = await launch()
    const headers = { 'sec-fetch-site': 'same-origin', 'x-tsr-serverfn': 'true' }
    const to = (name: string, method: string) =>
      send(`/_serverFn/${functions.get(name)}`, headers, method, undefined, orphan.port).catch(() => undefined)
    await to('getToday', 'GET') // opens the database
    expect(existsSync(join(orphan.dataDir, 'vire.lock'))).toBe(true)

    const end = ending(orphan.child)
    orphan.child.stdout?.destroy()
    orphan.child.stderr?.destroy()
    void to('getSession', 'GET') // no input, so the server logs a line
    expect(await end).toBe(1)
    expect(existsSync(join(orphan.dataDir, 'vire.lock'))).toBe(false)
  }, 15_000)

  it('handles a closed terminal from the moment it starts', async () => {
    const fresh = await launch()
    const end = ending(fresh.child)
    fresh.child.kill('SIGHUP')
    // A number is an exit the server chose. 'SIGHUP' would mean nothing was listening yet.
    expect(await end).toBe(1)
  }, 15_000)
})
