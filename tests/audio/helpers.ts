import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const box = (type: string, size: number) => {
  const data = Buffer.alloc(size)
  data.writeUInt32BE(size, 0)
  data.write(type, 4, 'latin1')
  return data
}

/** The smallest files the cache accepts. */
export const m4a = Buffer.concat([box('ftyp', 24), box('moov', 40), box('mdat', 200)])
export const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(200, 1)])
export const wav = (() => {
  const data = Buffer.alloc(244)
  data.write('RIFF', 0, 'latin1')
  data.writeUInt32LE(236, 4)
  data.write('WAVE', 8, 'latin1')
  return data
})()

/**
 * A stand-in for `say` or Piper. It notes its arguments in `args` and its standard input in `stdin`,
 * and copies a recording to the file named after -o or -f. It has Satu and Daniel, and the voices in `more`.
 */
export function fakeProgram(folder: string, name: string, recording: Buffer, more: readonly string[] = []): string {
  const program = join(folder, name)
  const source = join(folder, `${name}.recording`)
  writeFileSync(source, recording)
  writeFileSync(
    program,
    `#!/bin/sh
if [ "$2" = '?' ]; then
  echo 'Satu (Finnish (Finland)) fi_FI    # Hei!'
  echo 'Daniel (English (UK)) en_GB    # Hello!'
${more.map((voice) => `  echo '${voice}'\n`).join('')}  exit 0
fi
printf '%s\\n' "$*" >> '${folder}/args'
/bin/cat >> '${folder}/stdin'
while [ $# -gt 0 ]; do
  if [ "$1" = -o ] || [ "$1" = -f ]; then /bin/cp '${source}' "$2"; exit 0; fi
  shift
done
exit 1
`,
  )
  chmodSync(program, 0o755)
  return program
}
