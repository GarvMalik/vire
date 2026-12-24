/** REQ-6106 B8: the page may not give up on work that the server is allowed to go on with. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = 'src/components'
const sources = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name))
  .map((name) => ({ name, text: readFileSync(join(root, name), 'utf8') }))

/** The whole of every `call(...)` that sends this request. */
function calls(request: string): string[] {
  return sources.flatMap(({ text }) =>
    [...text.matchAll(/\bcall\(/g)].flatMap(({ index }) => {
      let depth = 0
      let end = index + 'call'.length
      do depth += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0
      while (depth > 0 && ++end < text.length)
      const whole = text.slice(index, end + 1)
      return whole.includes(`.${request}(`) ? [whole] : []
    }),
  )
}

describe('time limits', () => {
  it.each([
    // Waits for a model, up to 60 seconds.
    'suggestReformulation',
    // Goes through the whole database, or through a file of up to 100 million characters.
    'previewImport', 'runImport', 'undoImport', 'makeBackup', 'previewRestore', 'restoreBackup', 'moveDueDates', 'fitWeights', 'createSnapshot', 'enterRecovery',
    // Waits up to 30 seconds for other work to finish.
    'createProfile', 'switchProfile', 'deleteProfile', 'memoryReset', 'cleanSeedReset', 'exitRecovery', 'promoteSnapshot',
  ])('REQ-6106 B8 %s has a limit of its own', (request) => {
    const found = calls(request)
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter((c) => !c.includes('timeoutMs'))).toEqual([])
  })
})
