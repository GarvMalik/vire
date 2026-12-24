// Mechanical checks after edits and before a subagent finishes. No model discretion.
//   node .claude/hooks/verify.mjs edit   -> typecheck + lint
//   node .claude/hooks/verify.mjs full   -> typecheck + lint + unit tests
// Checks run one after another: together they overload an 8 GB machine and fail for no reason.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const manifest = resolve(root, 'package.json')
if (!existsSync(manifest) || !existsSync(resolve(root, 'node_modules'))) process.exit(0)

const mode = process.argv[2] ?? 'edit'
let input = {}
if (!process.stdin.isTTY) {
  try { input = JSON.parse(readFileSync(0, 'utf8') || '{}') } catch { /* run from a shell or git hook */ }
}
if (input.stop_hook_active) process.exit(0) // already retried once; do not loop
const edited = input.tool_input?.file_path
if (mode === 'edit' && edited && !/\.(ts|tsx|js|mjs|css|json)$/.test(edited)) process.exit(0)

// Several agents work at once. Each hears only about files in its own scope,
// so nobody tries to repair a file that someone else is halfway through writing.
const scopes = JSON.parse(readFileSync(resolve(root, '.claude/ownership.json'), 'utf8'))
const rolesFile = resolve(root, '.claude/agent-roles.local.json') // see scope-guard.mjs
const roles = existsSync(rolesFile) ? JSON.parse(readFileSync(rolesFile, 'utf8')) : {}
const role = roles[input.agent_id] ?? input.agent_type
const scope = Array.isArray(scopes[role]) ? scopes[role] : null
const roots = scope?.filter((g) => !g.startsWith('!')).map((g) => g.split('*')[0]) ?? null
const testDirs = roots?.filter((r) => r.startsWith('tests/') && r !== 'tests/e2e/' && existsSync(resolve(root, r))) ?? []
const mine = (text) => !roots || roots.some((r) => text.includes(r))

const bin = (name) => resolve(root, 'node_modules/.bin', name)
const lintTarget = mode === 'edit' && edited ? [edited] : (roots?.filter((r) => existsSync(resolve(root, r))) ?? ['.'])
const jobs = [
  { name: 'typecheck', cmd: bin('tsc'), args: ['--noEmit', '--pretty', 'false'], filter: true },
  { name: 'lint', cmd: bin('eslint'), args: ['--no-warn-ignored', '--no-error-on-unmatched-pattern', ...lintTarget] },
]
if (mode === 'full' && (!roots || testDirs.length)) jobs.push({ name: 'test:unit', cmd: bin('vitest'), args: ['run', '--passWithNoTests', ...testDirs] })

const run = ({ name, cmd, args, filter }) =>
  new Promise((done) => {
    const child = spawn(cmd, args, { cwd: root })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', (e) => done({ name, code: 1, output: String(e) }))
    child.on('close', (code) => {
      if (code === 0 || !filter || !roots) return done({ name, code, output })
      const own = output.split('\n').filter((l) => /error TS/.test(l) && mine(l))
      done({ name, code: own.length ? code : 0, output: own.join('\n') })
    })
  })

const failed = []
for (const job of jobs) {
  const result = await run(job)
  if (result.code !== 0) failed.push(result)
}
if (failed.length === 0) process.exit(0)
for (const f of failed) console.error(`--- ${f.name} failed ---\n${f.output.slice(-4000)}`)
process.exit(2)
