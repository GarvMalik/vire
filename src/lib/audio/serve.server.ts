/**
 * `GET /audio/<hash>`. Only recordings in the cache are served. Safari asks for byte ranges before it
 * plays anything, so one range per request is answered.
 */
import { audioDir, findRecording } from './cache.server'

type Range = { start: number; end: number }

/** Null means send everything: no header, several ranges, or one that cannot be read. */
export function parseRange(header: string | null, size: number): Range | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match) return null
  const [, from = '', to = ''] = match
  if (from === '' && to === '') return null
  if (from === '') {
    const length = Number(to)
    return length === 0 ? 'unsatisfiable' : { start: Math.max(0, size - length), end: size - 1 }
  }
  const start = Number(from)
  if (to !== '' && Number(to) < start) return null
  return start >= size ? 'unsatisfiable' : { start, end: to === '' ? size - 1 : Math.min(Number(to), size - 1) }
}

export async function serveAudio(hash: string, request: Request, dir: string = audioDir()): Promise<Response> {
  const found = await findRecording(dir, hash)
  if (!found) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
  const { data, type } = found
  const headers = new Headers({
    'content-type': type,
    'cache-control': 'private, max-age=31536000, immutable',
    'accept-ranges': 'bytes',
  })
  const range = parseRange(request.headers.get('range'), data.length)
  if (range === 'unsatisfiable') {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${data.length}`, 'cache-control': 'no-store' } })
  }
  const body = range ? data.subarray(range.start, range.end + 1) : data
  if (range) headers.set('content-range', `bytes ${range.start}-${range.end}/${data.length}`)
  headers.set('content-length', String(body.length))
  return new Response(request.method === 'HEAD' ? null : new Uint8Array(body), { status: range ? 206 : 200, headers })
}
