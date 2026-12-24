/** The order of the checks in src/start.ts: who may come in is asked before anything is read. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('~/styles/app.css?url', () => ({ default: '/assets/app.css' }))
import { turnOff, turnOn } from '~/server/access.server'
import { serverPort } from '~/server/request-guard.server'
import { startInstance } from '~/start'

const HOST = 'mac.example.ts.net'
let dir: string

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'vire-start-'))
  vi.stubEnv('VIRE_MODE', 'test')
  vi.stubEnv('VIRE_DATA_DIR', dir)
})
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

type Guard = (context: { request: Request; next: () => Promise<{ response: Response }> }) => Promise<Response | { response: Response }>

/** Sends a POST without a length, as a stream that counts how often it is read. */
async function send(host: string, origin: string) {
  const options = (await startInstance.getOptions()) as unknown as { requestMiddleware: { options: { server: Guard } }[] }
  const guard = options.requestMiddleware[0]!.options.server
  let pulls = 0
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        pulls++
        if (pulls > 3) controller.close()
        else controller.enqueue(new Uint8Array(1000))
      },
    },
    { highWaterMark: 0 },
  )
  const request = new Request(`http://127.0.0.1/_serverFn/abc`, { method: 'POST', body, duplex: 'half', headers: { host, origin } } as RequestInit)
  const next = vi.fn(() => Promise.resolve({ response: new Response('through') }))
  const answer = await guard({ request, next })
  return { status: (answer instanceof Response ? answer : answer.response).status, pulls, reached: next.mock.calls.length, used: request.bodyUsed }
}

describe('R7.1.1 REQ-028 the request guard', () => {
  it('R7.1.1 REQ-028 a request without a session is a 401 with its body unread', async () => {
    await turnOn(dir, HOST, 'pöllö lentää yöllä')
    expect(await send(HOST, `https://${HOST}`)).toEqual({ status: 401, pulls: 0, reached: 0, used: false })
  })

  it('R7.1.1 REQ-6101 a body without a length is still counted for who may come in', async () => {
    turnOff(dir)
    const own = `127.0.0.1:${serverPort(process.env, import.meta.env.DEV)}`
    expect(await send(own, `http://${own}`)).toMatchObject({ status: 200, pulls: 4, reached: 1 })
  })
})
