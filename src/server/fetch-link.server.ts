/**
 * Fetches a page the user linked to (REQ-021, architecture.md section 6). Only public hosts: every
 * address a name resolves to is checked, the connection goes to the address that was checked, and
 * each redirect starts again. Nothing on the page is run.
 */
import { lookup } from 'node:dns/promises'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP, isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import type { Readable } from 'node:stream'
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib'

export const MAX_BYTES = 2 * 1024 * 1024
export const TIME_LIMIT_MS = 10_000
const MAX_REDIRECTS = 3

/** Its message is written for the user and holds nothing from the page or the address. */
export class FetchError extends Error {
  override name = 'FetchError'
}

export type Address = { address: string; family: number }
/** Only tests give these. */
export type FetchOptions = {
  resolve?: (host: string) => Promise<Address[]>
  allowed?: (address: string) => boolean
  ports?: readonly number[]
  timeoutMs?: number
  signal?: AbortSignal | undefined
}

const reserved4 = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) reserved4.addSubnet(net, bits, 'ipv4')
reserved4.addAddress('168.63.129.16', 'ipv4')

// Only global unicast is let through, so loopback, link-local, unique local, multicast, and the
// mapped, compatible and NAT64 forms that carry an IPv4 address are all outside it.
const global6 = new BlockList()
global6.addSubnet('2000::', 3, 'ipv6')
const reserved6 = new BlockList()
// Teredo and 6to4 carry an IPv4 address inside them; the others are for documentation and tests.
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) reserved6.addSubnet(net, bits, 'ipv6')

/** A public IPv6 address can still be a neighbour on this network. */
function onThisNetwork(address: string, type: 'ipv4' | 'ipv6'): boolean {
  const own = new BlockList()
  for (const entry of Object.values(networkInterfaces()).flat()) {
    const [net, bits] = entry?.cidr?.split('/') ?? []
    // A very short prefix is a tunnel's catch-all, not a local network.
    if (net && Number(bits) >= 8) own.addSubnet(net, Number(bits), isIPv4(net) ? 'ipv4' : 'ipv6')
  }
  return own.check(address, type)
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return !reserved4.check(address, 'ipv4') && !onThisNetwork(address, 'ipv4')
  if (family !== 6 || address.includes('%')) return false
  return global6.check(address, 'ipv6') && !reserved6.check(address, 'ipv6') && !onThisNetwork(address, 'ipv6')
}

const resolveAll = (host: string): Promise<Address[]> => lookup(host, { all: true, verbatim: true })

function parseUrl(text: string, base: URL | undefined, ports: readonly number[]): URL {
  let url: URL
  try {
    url = new URL(text, base)
  } catch {
    throw new FetchError('That is not a web address.')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError('Only http and https links can be read.')
  if (url.username || url.password) throw new FetchError('Links with a user name in them are not read.')
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
  if (!ports.includes(port)) throw new FetchError('Only the usual web ports, 80 and 443, are read.')
  return url
}

/** Resolves once, checks every answer, and returns the one to connect to. */
async function checkedAddress(url: URL, options: FetchOptions, signal: AbortSignal): Promise<Address> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const family = isIP(host)
  let addresses: Address[]
  if (family) addresses = [{ address: host, family }]
  else {
    let stop = () => {}
    addresses = await Promise.race([
      (options.resolve ?? resolveAll)(host),
      new Promise<never>((_, reject) => {
        stop = () => reject(new FetchError('The link took too long.'))
        signal.addEventListener('abort', stop, { once: true })
      }),
    ])
      .catch((error: unknown) => {
        throw error instanceof FetchError ? error : new FetchError('That address could not be found. Check the link and the network.')
      })
      .finally(() => signal.removeEventListener('abort', stop))
  }
  const allowed = options.allowed ?? isPublicAddress
  const first = addresses[0]
  if (!first || !addresses.every((a) => allowed(a.address))) throw new FetchError('That link points to a private or reserved address, so it was not opened.')
  return first
}

function get(url: URL, to: Address, signal: AbortSignal): Promise<IncomingMessage> {
  const send = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise((resolve, reject) => {
    const request = send(url, {
      agent: false,
      signal,
      headers: { accept: 'text/html, text/plain;q=0.9, text/*;q=0.5', 'accept-encoding': 'gzip, deflate, br', 'user-agent': 'Vire' },
      // The name was resolved and checked already. It is not asked again.
      lookup: (_host, lookupOptions, done) => {
        if (lookupOptions.all) done(null, [to])
        else done(null, to.address, to.family)
      },
    })
    request.on('response', resolve)
    request.on('error', reject)
    request.end()
  })
}

const DECOMPRESS = { gzip: createGunzip, 'x-gzip': createGunzip, deflate: createInflate, br: createBrotliDecompress } as const

async function readBody(response: IncomingMessage, signal: AbortSignal): Promise<Buffer> {
  const encoding = (response.headers['content-encoding'] ?? 'identity').trim().toLowerCase()
  let stream: Readable = response
  if (encoding !== 'identity') {
    if (!Object.hasOwn(DECOMPRESS, encoding)) throw new FetchError('The page is packed in a way that is not supported.')
    const unpack = DECOMPRESS[encoding as keyof typeof DECOMPRESS]()
    response.on('error', (error) => unpack.destroy(error))
    stream = response.pipe(unpack)
  }
  const stop = () => stream.destroy(new FetchError('The link took too long.'))
  signal.addEventListener('abort', stop, { once: true })
  const chunks: Buffer[] = []
  let size = 0
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      size += chunk.length
      if (size > MAX_BYTES) throw new FetchError('The page is larger than 2 MB, so it was not read.')
      chunks.push(chunk)
    }
  } finally {
    signal.removeEventListener('abort', stop)
    response.destroy()
  }
  return Buffer.concat(chunks)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', Auml: 'Ä', ouml: 'ö', Ouml: 'Ö', aring: 'å', ndash: '–', mdash: String.fromCharCode(0x2014), rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' }
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/giu, (all, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name] ?? all
    const code = Number(name[1]?.toLowerCase() === 'x' ? `0x${name.slice(2)}` : name.slice(1))
    return code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' '
  })

const SKIPPED = new Set(['script', 'style', 'noscript', 'template', 'svg', 'nav', 'footer', 'iframe', 'select'])
const BLOCK = new Set(['p', 'div', 'br', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table', 'section', 'article', 'header', 'main', 'blockquote', 'pre'])

/** One pass over the text, so that a hostile page cannot make it slow. */
export function readableText(html: string): { title: string | null; text: string } {
  const parts: string[] = []
  let title: string | null = null
  let at = 0
  while (at < html.length) {
    const open = html.indexOf('<', at)
    if (open === -1) break
    parts.push(html.slice(at, open))
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4)
      at = end === -1 ? html.length : end + 3
      continue
    }
    const tag = /<(\/?)([a-z][a-z0-9-]*)|<[!?]/iy
    tag.lastIndex = open
    const found = tag.exec(html)
    if (!found) {
      parts.push('<')
      at = open + 1
      continue
    }
    const end = html.indexOf('>', open)
    if (end === -1) {
      at = html.length
      break
    }
    at = end + 1
    const name = found[2]?.toLowerCase() ?? ''
    if (BLOCK.has(name)) parts.push('\n')
    else parts.push(' ')
    if (!found[1] && (SKIPPED.has(name) || name === 'title') && html[end - 1] !== '/') {
      const close = new RegExp(`</${name}(?=[\\s/>])`, 'gi')
      close.lastIndex = at
      const closing = close.exec(html)
      if (name === 'title') title ??= decode(html.slice(at, closing?.index ?? at)).replace(/\s+/g, ' ').trim().slice(0, 200) || null
      const after = closing ? html.indexOf('>', closing.index) : -1
      at = after === -1 ? html.length : after + 1
    }
  }
  parts.push(html.slice(at))
  return { title, text: tidy(decode(parts.join(''))) }
}

const tidy = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n')

export async function fetchLink(link: string, options: FetchOptions = {}): Promise<{ title: string | null; text: string }> {
  const ports = options.ports ?? [80, 443]
  const limit = AbortSignal.timeout(options.timeoutMs ?? TIME_LIMIT_MS)
  const signal = options.signal ? AbortSignal.any([limit, options.signal]) : limit
  let url = parseUrl(link, undefined, ports)
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await get(url, await checkedAddress(url, options, signal), signal)
      const status = response.statusCode ?? 0
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        response.destroy()
        url = parseUrl(response.headers.location, url, ports)
        continue
      }
      if (status < 200 || status >= 300) {
        response.destroy()
        throw new FetchError(`The site answered with an error (${status}).`)
      }
      const [type = '', ...parameters] = (response.headers['content-type'] ?? '').split(';')
      const kind = type.trim().toLowerCase()
      if (!kind.startsWith('text/') && kind !== 'application/xhtml+xml') {
        response.destroy()
        throw new FetchError('The link is not a page of text.')
      }
      const body = await readBody(response, signal)
      const charset = /charset="?([\w-]+)/i.exec(parameters.join(';'))?.[1] ?? 'utf-8'
      let decoder: TextDecoder
      try {
        decoder = new TextDecoder(charset)
      } catch {
        decoder = new TextDecoder()
      }
      const raw = decoder.decode(body)
      const page = kind === 'text/html' || kind === 'application/xhtml+xml' ? readableText(raw) : { title: null, text: tidy(raw) }
      if (page.text === '') throw new FetchError('There is no readable text on that page.')
      return page
    }
    throw new FetchError('The link redirects too many times.')
  } catch (error) {
    if (error instanceof FetchError) throw error
    throw new FetchError(limit.aborted ? 'The link took too long.' : 'The link could not be read. Check it and the network.')
  }
}
