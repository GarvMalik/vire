import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
const css = read('src/styles/tokens.css')
const design = read('DESIGN.md')

type Oklch = [number, number, number]

function parse(value: string): Oklch {
  const m = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value)
  if (!m) throw new Error(`Not an oklch colour: ${value}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

/** OKLCH to WCAG relative luminance, through linear sRGB clipped to the gamut. */
function luminance([L, C, h]: Oklch): number {
  const a = C * Math.cos((h * Math.PI) / 180)
  const b = C * Math.sin((h * Math.PI) / 180)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const clip = (x: number) => Math.min(1, Math.max(0, x))
  const r = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const g = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const bl = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl
}

function contrast(x: string, y: string): number {
  const [hi, lo] = [luminance(parse(x)), luminance(parse(y))].sort((p, q) => q - p) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

function block(start: RegExp): Record<string, string> {
  const at = css.search(start)
  const body = css.slice(at, css.indexOf('\n}', at))
  return Object.fromEntries([...body.matchAll(/--color-([\w-]+): (oklch\([^)]*\));/g)].map((m): [string, string] => [m[1]!, m[2]!]))
}
const themes = { light: block(/^@theme \{/m), dark: block(/^\[data-theme='dark'\] \{/m) }

/** The rows of the colour table in DESIGN.md section 2.1. */
const table = [...design.matchAll(/^\| `([\w-]+)`[^|]*\| (.+?) \| *([\d.]*) *\| (.+?) \| *([\d.]*) *\|/gm)].map((m) => ({
  name: m[1]!,
  light: m[2]!,
  lightWorst: m[3] ? Number(m[3]) : null,
  dark: m[4]!,
  darkWorst: m[5] ? Number(m[5]) : null,
}))

const GROUNDS = ['canvas', 'surface', 'elevated']
const TEXT = ['ink', 'ink-muted', 'ink-subtle', 'fjord', 'pine', 'ochre', 'terracotta', 'slate-en']
const ACCENTS = ['fjord', 'pine', 'ochre', 'terracotta', 'slate-en']
const colour = (theme: 'light' | 'dark', name: string) => {
  const value = themes[theme][name]
  if (!value) throw new Error(`No --color-${name} in ${theme}`)
  return value
}
const worst = (theme: 'light' | 'dark', name: string) => Math.min(...GROUNDS.map((g) => contrast(colour(theme, name), colour(theme, g))))

describe('REQ-025 tokens.css matches the DESIGN.md colour table', () => {
  it('reads all 15 rows, and defines the same names in both themes', () => {
    const names = table.map((r) => r.name).sort()
    expect(names).toHaveLength(15)
    expect(Object.keys(themes.light).sort()).toEqual(names)
    expect(Object.keys(themes.dark).sort()).toEqual(names)
  })

  it.each(table.filter((r) => r.name !== 'on-accent'))('$name has the listed values', (row) => {
    expect(row.light).toBe(`\`${colour('light', row.name)}\``)
    expect(row.dark).toBe(`\`${colour('dark', row.name)}\``)
  })

  it('on-accent is elevated in light and canvas in dark', () => {
    expect(colour('light', 'on-accent')).toBe(colour('light', 'elevated'))
    expect(colour('dark', 'on-accent')).toBe(colour('dark', 'canvas'))
  })
})

describe('REQ-025 contrast, recomputed from tokens.css', () => {
  for (const theme of ['light', 'dark'] as const) {
    it.each(TEXT)(`${theme}: %s text is at least 4.5:1 on every ground`, (name) => {
      expect(worst(theme, name)).toBeGreaterThanOrEqual(4.5)
    })
    it(`${theme}: control edges are at least 3:1 on every ground`, () => {
      expect(worst(theme, 'control')).toBeGreaterThanOrEqual(3)
    })
    it.each(ACCENTS)(`${theme}: on-accent on %s is at least 4.5:1`, (name) => {
      expect(contrast(colour(theme, 'on-accent'), colour(theme, name))).toBeGreaterThanOrEqual(4.5)
    })
    it.each(table.filter((r) => r[`${theme}Worst`] !== null && r.name !== 'on-accent'))(`${theme}: $name has the listed worst ratio`, (row) => {
      expect(Math.abs(worst(theme, row.name) - row[`${theme}Worst`]!)).toBeLessThan(0.02)
    })
    it(`${theme}: on-accent has the listed worst ratio`, () => {
      const row = table.find((r) => r.name === 'on-accent')!
      const low = Math.min(...ACCENTS.map((a) => contrast(colour(theme, 'on-accent'), colour(theme, a))))
      expect(Math.abs(low - row[`${theme}Worst`]!)).toBeLessThan(0.02)
    })
  }
})

describe('REQ-025 the other tokens of DESIGN.md section 2', () => {
  it.each(['color', 'font', 'text', 'radius', 'shadow', 'ease', 'animate', 'blur'])('clears the default %s scale', (scale) => {
    expect(css).toContain(`--${scale}-*: initial;`)
  })

  it('has the layout sizes', () => {
    const sizes = { rail: '240px', 'rail-slim': '56px', sheet: '720px', palette: '640px', drawer: '440px', 'margin-note': '220px', measure: '68ch', 'palette-top': '12vh', 'drawer-tall': '88vh' }
    for (const [name, value] of Object.entries(sizes)) expect(css).toContain(`--spacing-${name}: ${value};`)
  })

  it('has the type ramp at both widths', () => {
    const px = (rem: string) => Number(rem) * 16
    const values = (name: string) =>
      [...css.matchAll(new RegExp(`--text-${name}(?:--line-height)?: ([\\d.]+)rem;`, 'g'))].map((m) => px(m[1]!))
    const rows = [...design.matchAll(/^\| `(\w+)` \| [^|]+ \| (\d+) \/ (\d+) \| (\d+) \/ (\d+) \|/gm)]
    expect(rows).toHaveLength(8)
    for (const [, name, size, line, wide, wideLine] of rows) {
      const narrow = [Number(size), Number(line)]
      const all = size === wide ? narrow : [...narrow, Number(wide), Number(wideLine)]
      expect(values(name!), name).toEqual(all)
    }
  })

  it('has the radii, shadow and eases', () => {
    for (const line of ['--radius-sm: 4px;', '--radius-md: 8px;', '--radius-lg: 12px;', '--shadow-layer: 0 12px 32px -12px oklch(0.233 0.0098 248.2 / 0.25);', '--spacing: 0.25rem;'])
      expect(css).toContain(line)
    expect(css).toMatch(/--ease-out-snappy: cubic-bezier/)
    expect(css).toMatch(/--ease-drawer: cubic-bezier/)
  })
})
