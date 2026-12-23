/** Loaded into a server before the app: every connection that would leave this computer fails, and is written down in VIRE_E2E_TRIED. */
import { appendFileSync } from 'node:fs'
import dns from 'node:dns'
import net from 'node:net'

const tried = process.env.VIRE_E2E_TRIED
const refuse = (what: string) => {
  if (tried) appendFileSync(tried, `${what}\n`)
  return Object.assign(new Error('The test has cut the network.'), { code: 'ENETUNREACH' })
}
const here = (host: string | undefined) => host === undefined || /^(?:127\.|localhost$|::1$)/.test(host)
const text = (value: unknown) => (typeof value === 'string' ? value : undefined)

type Connect = (this: net.Socket, ...given: unknown[]) => net.Socket
const connect = Reflect.get(net.Socket.prototype, 'connect') as Connect
const guarded: Connect = function (...given) {
  // `connect(options)`, `connect(port, host)`, or the options in a list, as the http client sends them.
  const first: unknown = Array.isArray(given[0]) ? given[0][0] : given[0]
  const host = text(typeof first === 'object' && first !== null ? Reflect.get(first, 'host') : given[1])
  if (here(host)) return Reflect.apply(connect, this, given)
  process.nextTick(() => this.destroy(refuse(`connect ${host}`)))
  return this
}
Reflect.set(net.Socket.prototype, 'connect', guarded)

type Lookup = (host: string, ...rest: unknown[]) => Promise<unknown>
const lookup = Reflect.get(dns.promises, 'lookup') as Lookup
const guardedLookup: Lookup = (host, ...rest) => (here(host) ? Reflect.apply(lookup, dns.promises, [host, ...rest]) : Promise.reject(refuse(`lookup ${host}`)))
Reflect.set(dns.promises, 'lookup', guardedLookup)
