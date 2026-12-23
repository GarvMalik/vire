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

// REQ-6101 (CVE-2026-102989): assert every resolved TanStack Start package clears the XSS fix floor.
function compareSemver(a, b) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}
const lockfile = readFileSync('pnpm-lock.yaml', 'utf8')
for (const [pkg, minVersion] of [
  ['@tanstack/start-server-core', '1.169.39'],
  ['@tanstack/react-start', '1.168.60'],
]) {
  const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const versions = [...new Set([...lockfile.matchAll(new RegExp(`['"]?${escaped}@(\\d+\\.\\d+\\.\\d+)`, 'g'))].map((m) => m[1]))]
  expect(versions.length > 0, `no resolved versions found for ${pkg} in pnpm-lock.yaml`)
  for (const version of versions) expect(compareSemver(version, minVersion) >= 0, `${pkg}@${version} is below security floor ${minVersion}`)
}

try {
  let health
  for (let i = 0; i < 80 && !health; i++) {
    health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined)
    if (!health) await new Promise((r) => setTimeout(r, 100))
  }
  expect(health, 'server did not answer /health')
  expect(health?.analyser, 'Voikko did not load in the build')
  expect(health?.optimiser, 'the optimiser did not load in the build')
  expect(/^v(?:24|25)\./.test(health?.node ?? ''), `runs on ${health?.node}, expected Node >=24`)

  // REQ-6101: /_serverFn/* must carry a restrictive Content-Security-Policy blocking inline scripts.
  const fnReply = await fetch(`http://127.0.0.1:${port}/_serverFn/unknown`)
  const fnCsp = fnReply.headers.get('content-security-policy') ?? ''
  expect(fnCsp.includes("script-src 'nonce-") && fnCsp.includes("object-src 'none'") && !fnCsp.includes('unsafe-'), `weak CSP on /_serverFn/*: ${fnCsp}`)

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
