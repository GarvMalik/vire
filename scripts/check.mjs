// Runs every static and unit check at the same time and reports all failures together.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts
const names = ['typecheck', 'lint', 'test:unit', 'audit:ui', 'content:check'].filter((name) => name in scripts)
const run = (name) =>
  new Promise((done) => {
    const started = performance.now()
    const child = spawn('pnpm', ['--silent', 'run', name])
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('close', (code) => done({ name, code, output, seconds: ((performance.now() - started) / 1000).toFixed(1) }))
  })

const results = await Promise.all(names.map(run))
for (const r of results) if (r.code !== 0) console.error(`\n--- ${r.name} ---\n${r.output}`)
for (const r of results) console.log(`${r.code === 0 ? 'pass' : 'FAIL'}  ${r.name}  ${r.seconds}s`)
process.exit(results.some((r) => r.code !== 0) ? 1 : 0)
