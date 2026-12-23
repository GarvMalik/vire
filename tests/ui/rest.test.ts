import { afterEach, describe, expect, it, vi } from 'vitest'
import { restDigits, SETTLE_MS } from '~/components/keys/rest'

/** Stands in for the window: hands each key to the listeners, and says whether it got through. */
function keyboard() {
  const target = new EventTarget()
  vi.stubGlobal('window', target)
  return (key: string, repeat = false) => {
    let through = false
    const last = () => (through = true)
    target.addEventListener('keydown', last)
    target.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, repeat, metaKey: false, ctrlKey: false, altKey: false }))
    target.removeEventListener('keydown', last)
    return through
  }
}

describe('REQ-007 digits rest after one of them has changed what they mean', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  const at = (ms: number) => vi.spyOn(performance, 'now').mockReturnValue(ms)

  it('swallows a second press, and lets one through after the moment', () => {
    const press = keyboard()
    at(0)
    restDigits()
    at(100)
    expect(press('3')).toBe(false)
    at(SETTLE_MS)
    expect([press('3'), press('3')]).toEqual([true, true])
  })
  it('swallows the repeats of a held digit for as long as it is held', () => {
    const press = keyboard()
    at(0)
    restDigits()
    at(SETTLE_MS * 5)
    expect([press('2', true), press('2', true)]).toEqual([false, false])
    expect([press('2'), press('2', true)]).toEqual([true, true])
  })
  it('ends with any other key', () => {
    const press = keyboard()
    at(0)
    restDigits()
    at(50)
    expect([press(' '), press('3')]).toEqual([true, true])
  })
})
