// PreToolUse guard: a named subagent may only write inside its scope in ownership.json.
// The main session (no agent_type) and agents not in the roster are not restricted here.
// Limit: this covers Write/Edit/NotebookEdit. Bash can still write files, so agent
// prompts forbid that and the orchestrator checks `git status` before each merge.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const scopes = JSON.parse(readFileSync(resolve(root, '.claude/ownership.json'), 'utf8'))
// A session that cannot load custom agent types runs the specialists as general agents.
// The orchestrator then registers agent id -> role in this file.
const rolesFile = resolve(root, '.claude/agent-roles.local.json')
const roles = existsSync(rolesFile) ? JSON.parse(readFileSync(rolesFile, 'utf8')) : {}
const agent = roles[input.agent_id] ?? input.agent_type
if (!agent || agent.startsWith('$') || !(agent in scopes)) process.exit(0)

const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path
if (!target) process.exit(0)
const path = relative(root, resolve(input.cwd ?? root, target))

const toRegExp = (glob) =>
  new RegExp(
    '^' +
      glob
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*/g, '\0')
        .replace(/\*/g, '[^/]*')
        .replace(/\0/g, '.*') +
      '$',
  )

const matches = (glob) => toRegExp(glob).test(path)
const allowed = scopes[agent].filter((glob) => !glob.startsWith('!'))
const excluded = scopes[agent].filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1))
if (allowed.some(matches) && !excluded.some(matches)) process.exit(0)
console.error(
  `Blocked: ${agent} may not write ${path}. Allowed: ${scopes[agent].join(', ') || 'nothing (read-only)'}. ` +
    'Report the change you need to the orchestrator instead.',
)
process.exit(2)
