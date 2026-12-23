/** How long digits rest after one of them has changed what they mean, so that a double press does not act twice. */
export const SETTLE_MS = 600

/** Swallows digits for a moment, also where focus has just moved into a text field. Any other key ends it: the user has moved on. So does the first digit pressed anew after that moment. */
export function restDigits(): void {
  const until = performance.now() + SETTLE_MS
  const stop = (event: KeyboardEvent) => {
    // A key that is still held repeats itself, for as long as it is held.
    const rests = event.repeat || performance.now() < until
    if (!rests || !/^\d$/.test(event.key) || event.metaKey || event.ctrlKey || event.altKey) return window.removeEventListener('keydown', stop, { capture: true })
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  window.addEventListener('keydown', stop, { capture: true })
}
