import { describe, expect, it } from 'vitest'
// @ts-expect-error: plain JavaScript, no types needed
import { audit as untyped } from '../../scripts/audit-ui.mjs'

const audit = untyped as (source: string, file: string) => { rule: string }[]
const rules = (source: string, file = 'src/x.tsx') => audit(source, file).map((f) => f.rule)
const css = 'src/x.css'

const banned: [string, string, string?][] = [
  ['S01', '<div className="bg-linear-to-r" />'],
  ['S01', 'a { background: linear-gradient(red, blue) }', css],
  ['S02', '<div className="md:backdrop-blur-sm" />'],
  ['S02', 'a { backdrop-filter: blur(4px) }', css],
  ['S03', 'a { font-family: Inter, sans-serif }', css],
  ['S04', '<path fill="#fff" />'],
  ['S04', 'a { color: oklch(0.5 0.1 20) }', css],
  ['S04', 'a { background: white }', css],
  ['S05', '<p>Done ✨</p>'],
  ['S05', 'const s = "🔥"'],
  ['S06', '<div className="shadow-lg" />'],
  ['S06', 'a { box-shadow: 0 1px 2px var(--color-ink) }', css],
  ['S07', '<div className="transition-all" />'],
  ['S07', '<div className="motion-safe:animate-pulse" />'],
  ['S07', '<div className="ease-in" />'],
  ['S07', 'a { transition: all 1s }', css],
  ['S07', 'a { animation: x 1s infinite }', css],
  ['S08', '<a className="outline-none" />'],
  ['S08', 'a:focus { outline: none }', css],
  ['S09', '<h2 className="uppercase" />'],
  ['S09', 'a { text-transform: uppercase }', css],
  ['S10', '<p>Loading...</p>'],
  ['S10', '<Spinner />'],
  ['S11', '<input placeholder="Word" />'],
  ['S12', '<p>One \u2014 two</p>'],
  ['S12', 'const s = "One \u2014 two"'],
  ['S13', '<p className="text-blue-500" />'],
  ['S13', '<p className="hover:bg-white" />'],
  ['S13', '<p className="text-[13px]" />'],
  ['S13', 'a { @apply w-[3px]; }', css],
  ['S14', '<span className="w-4.5 h-4.5" />'],
  ['S14', '<button className="-mr-3.25 gap-2.5" />'],
]

const allowed: [string, string, string?][] = [
  ['S01', '<div className="border-b to-b" />'],
  ['S03', 'a { font-family: var(--font-serif) }', css],
  ['S04', 'a { color: var(--color-ink) }', css],
  ['S04', '<a href="#main">Skip to the text</a>'],
  ['S05', '<p>12 of 34, 3 left</p>'],
  ['S06', '<div className="shadow-layer" />'],
  ['S07', '<div className="transition-colors ease-in-out-smooth" />'],
  ['S08', '<a className="outline-none focus-visible:outline-2" />'],
  ['S08', 'a:focus:not(:focus-visible) { outline: none }', css],
  ['S08', 'a { outline: none } a:focus-visible { outline: 2px solid var(--color-fjord) }', css],
  ['S10', '<p>Loading 12 cards from the backup</p>'],
  ['S11', '<><label htmlFor="w">Word</label><input id="w" placeholder="kukka" /></>'],
  ['S11', '<label>Word <input placeholder="kukka" /></label>'],
  ['S12', '<p>Standard: kirjakieli, spoken: puhekieli</p>'],
  ['S13', '<p className="text-ink bg-surface text-slate-en border-fjord/12 max-w-sheet" />'],
  ['S14', '<div className="p-4 w-5 h-5 -mr-3 gap-3" />'],
]

describe('ban list', () => {
  it.each(banned)('%s catches %s', (rule, source, file) => expect(rules(source, file)).toContain(rule))
  it.each(allowed)('%s lets through %s', (_rule, source, file) => expect(rules(source, file)).toEqual([]))
  it('has a failing sample for every rule', () => {
    expect([...new Set(banned.map(([r]) => r))].sort()).toEqual(Array.from({ length: 14 }, (_, i) => `S${String(i + 1).padStart(2, '0')}`))
  })
})
