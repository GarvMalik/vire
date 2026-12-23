// Checks the production build: loopback only, native modules present, no server code or keys in client files.
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { networkInterfaces, tmpdir } from 'node:os'
import { join } from 'node:path'

const port = 43000 + (process.pid % 900)
const dataDir = mkdtempSync(join(tmpdir(), 'vire-smoke-'))
const dummyKey = 'sk-dummy-key-for-leak-test'
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { ...process.env, VIRE_MODE: 'test', VIRE_DATA_DIR: dataDir, VIRE_CONTENT_DIR: join(dataDir, 'no-content'), HOST: '127.0.0.1', PORT: String(port), ANTHROPIC_API_KEY: dummyKey },
})
let log = ''
server.stdout.on('data', (d) => (log += d))
server.stderr.on('data', (d) => (log += d))

const problems = []
const expect = (condition, message) => condition || problems.push(message)
try {
  let health
  for (let i = 0; i < 80 && !health; i++) {
    health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined)
    if (!health) await new Promise((r) => setTimeout(r, 100))
  }
  expect(health, 'server did not answer /health')
  expect(health?.analyser, 'Voikko did not load in the build')
  expect(health?.optimiser, 'the optimiser did not load in the build')
  expect(health?.node?.startsWith('v24.'), `runs on ${health?.node}, not Node 24`)

  const listening = execFileSync('lsof', ['-nP', '-a', '-p', String(server.pid), '-iTCP', '-sTCP:LISTEN']).toString()
  expect(listening.includes(`127.0.0.1:${port}`) && !listening.includes('*:'), `listens beyond loopback:\n${listening}`)
  const lan = Object.values(networkInterfaces()).flat().find((n) => n?.family === 'IPv4' && !n.internal)?.address
  if (lan) {
    const reached = await fetch(`http://${lan}:${port}/health`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)
    expect(!reached, `reachable at ${lan}`)
  }

  const files = readdirSync('.output/public', { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.(js|html|css|json)$/.test(f.name))
  const client = files.map((f) => readFileSync(join(f.parentPath, f.name), 'utf8')).join('\n')
  expect(!/libsql|voikko|ANTHROPIC_API_KEY|AZURE_SPEECH|review_logs/i.test(client), 'server code found in client files')
  expect(!client.includes(dummyKey) && !log.includes(dummyKey), 'the key leaked into client files or logs')
} finally {
  server.kill()
  rmSync(dataDir, { recursive: true, force: true })
}
if (problems.length) {
  console.error(problems.join('\n'), '\n', log.slice(-2000))
  process.exit(1)
}
console.log('build smoke test passed')
