/**
 * Hand-made SVG. Horizontal places are percentages and vertical ones pixels, with no viewBox, so
 * that the drawing fits any width and the words in it stay their own size.
 */
import type { Track } from '~/lib/shared/card'
import { count, percent } from './figures'

const TEXT = 'fill-ink-muted type-hint'
const GRID = 'stroke-border'

/** Bars from zero, with three gridlines. `ticks` are the words under chosen bars. */
export function Bars({ name, values, top, ticks, track = 'fi' }: { name: string; values: number[]; top: number; ticks: { at: number; text: string }[]; track?: Track }) {
  const height = 176
  const base = height - 24
  const y = (value: number) => base - (value / top) * (base - 8)
  const step = 100 / values.length
  return (
    <div role="img" aria-label={name} className="flex gap-2">
      <svg aria-hidden="true" className="w-12 shrink-0 overflow-visible" height={height}>
        {[0, top / 2, top].map((value) => (
          <text key={value} x="100%" y={y(value) + 4} textAnchor="end" className={TEXT}>
            {count(value)}
          </text>
        ))}
      </svg>
      <svg aria-hidden="true" className="min-w-0 flex-1 overflow-visible" height={height}>
        {[top / 2, top].map((value) => (
          <line key={value} x1="0" x2="100%" y1={y(value)} y2={y(value)} className={GRID} />
        ))}
        {values.map((value, i) => (
          <rect key={i} x={`${i * step + step * 0.15}%`} width={`${step * 0.7}%`} y={y(value)} height={base - y(value)} className={track === 'en' ? 'fill-slate-en' : 'fill-fjord'} />
        ))}
        <line x1="0" x2="100%" y1={base} y2={base} className={GRID} />
        {ticks.map(({ at, text }) => (
          <text
            key={at}
            x={`${at === 0 ? 0 : at === values.length - 1 ? 100 : (at + 0.5) * step}%`}
            y={height - 6}
            textAnchor={at === 0 ? 'start' : at === values.length - 1 ? 'end' : 'middle'}
            className={TEXT}
          >
            {text}
          </text>
        ))}
      </svg>
    </div>
  )
}

/** Predicted against recalled, with the line where the two are equal. */
export function Calibration({ name, floor, points }: { name: string; floor: number; points: { predicted: number; actual: number; count: number; hollow: boolean }[] }) {
  const height = 264
  const top = 28
  const base = height - 40
  const share = (value: number) => (value - floor) / (1 - floor)
  const x = (value: number) => `${share(value) * 100}%`
  const y = (value: number) => base - share(value) * (base - top)
  const most = Math.max(...points.map((p) => p.count))
  const lines = [floor, (floor + 1) / 2, 1]
  return (
    <div role="img" aria-label={name} className="flex gap-2 pr-3">
      <svg aria-hidden="true" className="w-12 shrink-0 overflow-visible" height={height}>
        <text x="0" y="12" className={TEXT}>
          recalled
        </text>
        {lines.map((value) => (
          <text key={value} x="100%" y={y(value) + 4} textAnchor="end" className={TEXT}>
            {percent(value)}
          </text>
        ))}
      </svg>
      <svg aria-hidden="true" className="min-w-0 flex-1 overflow-visible" height={height}>
        {lines.map((value) => (
          <line key={value} x1="0" x2="100%" y1={y(value)} y2={y(value)} className={GRID} />
        ))}
        <line x1="0" x2="100%" y1={base} y2={top} strokeDasharray="4 4" className="stroke-control" />
        {points.map((p, i) => (
          <circle key={i} cx={x(p.predicted)} cy={y(p.actual)} r={4 + 5 * Math.sqrt(p.count / most)} strokeWidth="2" className={p.hollow ? 'fill-canvas stroke-fjord' : 'fill-fjord stroke-fjord'} />
        ))}
        <text x="0" y={base + 20} className={TEXT}>
          {percent(floor)}
        </text>
        <text x="50%" y={base + 20} textAnchor="middle" className={TEXT}>
          predicted
        </text>
        <text x="100%" y={base + 20} textAnchor="end" className={TEXT}>
          100%
        </text>
      </svg>
    </div>
  )
}
