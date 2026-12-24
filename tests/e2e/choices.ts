import type { Page } from '@playwright/test'

/** The choices, of every drop-down in view, that are wider than the room they are shown in. */
export const cutChoices = (page: Page): Promise<string[]> =>
  page.locator('#content select').evaluateAll((all) =>
    (all as HTMLSelectElement[]).flatMap((e) => {
      const style = getComputedStyle(e)
      const pen = document.createElement('canvas').getContext('2d')!
      pen.font = style.font
      const room = e.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
      return [...e.options].filter((o) => pen.measureText(o.text).width > room).map((o) => o.text)
    }),
  )
