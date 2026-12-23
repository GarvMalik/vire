import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { audioHash, saveRecording } from '~/lib/audio/cache.server'
import { serveAudio } from '~/lib/audio/serve.server'
import { m4a } from './helpers'

let root: string
const hash = audioHash({ provider: 'say', voice: 'Satu', rate: 1, format: 'm4a', text: 'hei' })

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vire-serve-'))
  writeFileSync(join(root, 'secret.m4a'), m4a)
  await saveRecording(join(root, 'audio'), hash, 'm4a', m4a)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const get = (id: string, headers: Record<string, string> = {}, method = 'GET') =>
  serveAudio(id, new Request(`http://127.0.0.1/audio/x`, { headers, method }), join(root, 'audio'))
const bytes = async (response: Response) => Buffer.from(await response.arrayBuffer())

describe('GET /audio/<hash>', () => {
  it('REQ-015 serves a saved file with its type and caching', async () => {
    const response = await get(hash)
    expect(response.status).toBe(200)
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'content-type': 'audio/mp4',
      'content-length': String(m4a.length),
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=31536000, immutable',
    })
    expect(await bytes(response)).toEqual(m4a)
  })

  it.each([
    ['bytes=0-1', 0, 1],
    ['bytes=10-', 10, m4a.length - 1],
    ['bytes=-8', m4a.length - 8, m4a.length - 1],
    ['bytes=200-99999', 200, m4a.length - 1],
  ])('REQ-011 answers the range %s', async (range, start, end) => {
    const response = await get(hash, { range })
    expect(response.status).toBe(206)
    expect(response.headers.get('content-range')).toBe(`bytes ${start}-${end}/${m4a.length}`)
    expect(await bytes(response)).toEqual(m4a.subarray(start, end + 1))
  })

  it('refuses a range past the end and ignores one it cannot read', async () => {
    const past = await get(hash, { range: `bytes=${m4a.length}-` })
    expect([past.status, past.headers.get('content-range')]).toEqual([416, `bytes */${m4a.length}`])
    for (const range of ['bytes=5-2', 'bytes=0-1,4-5', 'items=0-1']) expect((await get(hash, { range })).status).toBe(200)
  })

  it('answers HEAD without a body', async () => {
    const response = await get(hash, {}, 'HEAD')
    expect(response.headers.get('content-length')).toBe(String(m4a.length))
    expect((await bytes(response)).length).toBe(0)
  })

  it.each(['../secret', '..%2Fsecret', `${hash}.m4a`, hash.toUpperCase(), hash.slice(1), 'f'.repeat(64), ''])(
    'REQ-019 finds nothing for %j',
    async (id) => expect((await get(id)).status).toBe(404),
  )
})
