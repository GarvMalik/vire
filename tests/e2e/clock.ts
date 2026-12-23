/**
 * Loaded into a server before the app: moves its clock on by VIRE_E2E_AHEAD_MS, so that days can pass in a test,
 * and stops the server when the test runner that started it is gone, as after a time limit or a kill.
 */
const runner = process.ppid
setInterval(() => {
  if (process.ppid !== runner) process.kill(process.pid, 'SIGTERM')
}, 1000).unref()

const ahead = Number(process.env.VIRE_E2E_AHEAD_MS ?? 0)
const Real = Date

class Shifted extends Real {
  constructor(...given: [] | [number | string | Date]) {
    if (given.length === 0) super(Real.now() + ahead)
    else super(...given)
  }
  static override now() {
    return Real.now() + ahead
  }
}
// Date.UTC and Date.parse are inherited. The third to seventh arguments of `new Date` are not used by the app.
if (ahead !== 0) globalThis.Date = Shifted as DateConstructor
