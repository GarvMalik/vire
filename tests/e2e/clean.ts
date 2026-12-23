import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

const SIZES = [[1440, 900], [390, 844], [320, 568], [720, 450]] as const

/** The controls that cannot be brought clear of the bars that stay in place, wherever the page is scrolled. */
const stuck = (page: Page) =>
  page.evaluate(() => {
    const top = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document
    const from = window.scrollY
    const out: string[] = []
    for (const e of top.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, summary')) {
      if (!e.checkVisibility({ visibilityProperty: true }) || e.closest('.sr-only') || e.classList.contains('sr-only')) continue
      // As the browser does when focus comes to it: only as far as needed.
      e.scrollIntoView({ block: 'nearest' })
      const box = e.getBoundingClientRect()
      const clear = [0.1, 0.5, 0.9].every((at) => {
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height * at)
        return hit !== null && (e.contains(hit) || (e instanceof HTMLInputElement && Boolean(hit.closest('label')?.contains(e))))
      })
      if (!clear) out.push(`${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.textContent ?? e.id).trim().slice(0, 60)}`)
    }
    window.scrollTo(0, from)
    return out
  })

/**
 * axe at 1440 and 390px, every control clear of the bars, and no sideways scrolling at 320px and 200% zoom
 * (1440 by 900 becomes 720 by 450) either.
 *
 * axe measures only the part of a control that is not covered, so one that happens to be scrolled half
 * under the bar at the bottom of a phone counts as too small. axe therefore looks at a window as tall as
 * the page, where nothing is covered, and `stuck` makes sure that nothing has to stay covered in a real one.
 */
export async function clean(page: Page, state: string) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    const at = `${state} at ${width}px`
    if (width === 1440 || width === 390) {
      // The drawer and the wizard's form slide in, and are measured where they stand still.
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))))
      expect.soft(await stuck(page), `${at}: controls under a bar`).toEqual([])
      const inside = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('dialog[open]')].map((d) => Math.ceil(d.scrollHeight / 0.88) + 4)))
      if (inside > height) await page.setViewportSize({ width, height: inside })
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      expect.soft(violations.map((v) => `${at}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
      if (inside > height) await page.setViewportSize({ width, height })
    }
    const { wide, view } = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }))
    expect.soft(wide, `${at} scrolls sideways`).toBeLessThanOrEqual(view)
  }
}
