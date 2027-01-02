import { useId, useRef } from 'react'
import type { ForecastCycle } from '../../types'
import { niceTicks, type ForecastOutlook } from '../../lib/forecastOutlook'
import { formatForecastDay } from '../../lib/forecastScenario'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { ResponsiveChartFrame } from '../ui/ResponsiveChartFrame'

interface ForecastOutlookChartProps {
  outlook: ForecastOutlook
  /** The same balance without the user's changes, drawn dashed behind it. */
  before: ForecastOutlook | null
  cycles: ForecastCycle[]
  color: string
  /** Stability's target, drawn only when that is the balance on show. */
  target: number | null
  summary: string
  currency: string
  masked: boolean
  activeIndex: number | null
  onActiveIndexChange: (index: number | null) => void
}

const WIDTH = 1000
const HEIGHT = 300
/** Dates that fit under a phone's plot, and under a wide one. */
const MAX_LABELS = 4
const MAX_LABELS_WIDE = 7
/** Share of the width the rest of this cycle needs before "Today" fits beside the next label. */
const MIN_TODAY_SPAN = 0.3
const MIN_TODAY_SPAN_WIDE = 0.17

const day = (date: string) => Date.parse(`${date}T00:00:00Z`)
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })

/**
 * Daily balance as steps, because money moves on dates rather than sliding between them. The part
 * of the line under zero turns to the danger colour. Every date marked is the day a cycle starts.
 */
export function ForecastOutlookChart({
  outlook, before, cycles, color, target, summary, currency, masked, activeIndex, onActiveIndexChange,
}: ForecastOutlookChartProps) {
  const clipId = useId()
  const plotRef = useRef<HTMLDivElement>(null)
  const { points } = outlook
  const start = day(points[0].date)
  const span = Math.max(1, day(points[points.length - 1].date) - start)
  const at = (date: string) => (day(date) - start) / span
  const values = [...points, ...before?.points ?? []].map(point => point.balance)
  const ticks = niceTicks(Math.min(...values), Math.max(...values, target ?? 0))
  const min = ticks[0]
  const max = ticks[ticks.length - 1]
  const y = (value: number) => (1 - (value - min) / (max - min)) * HEIGHT
  const zero = y(0)

  const stepPath = (steps: ForecastOutlook['points']) => steps.reduce((path, point, index) => index === 0
    ? `M0,${y(point.balance)}`
    : `${path} H${at(point.date) * WIDTH} V${y(point.balance)}`, '')
  const balancePath = stepPath(points)

  // Twelve dates would run into each other, so long forecasts skip some, and a phone skips more.
  const labelled = cycles.filter(cycle => !cycle.isCurrent)
  const every = Math.ceil(labelled.length / MAX_LABELS)
  const everyWide = Math.ceil(labelled.length / MAX_LABELS_WIDE)
  const todaySpan = labelled.length === 0 ? 1 : at(labelled[0].start)
  const active = activeIndex === null ? null : points[activeIndex] ?? null
  const marked = active ?? points[points.length - 1]

  const selectNearest = (clientX: number) => {
    const bounds = plotRef.current?.getBoundingClientRect()
    if (!bounds || bounds.width === 0 || masked) return
    const target = (clientX - bounds.left) / bounds.width
    onActiveIndexChange(points.reduce((best, point, index) =>
      Math.abs(at(point.date) - target) < Math.abs(at(points[best].date) - target) ? index : best, 0))
  }

  return (
    <div className={cn('min-w-0', masked && 'pointer-events-none select-none blur-md')} aria-hidden={masked || undefined}>
      <ResponsiveChartFrame
        // A finger can slide along the line while an upward swipe still scrolls the page, and
        // lifting it returns the figure to the end of the forecast.
        className="cursor-crosshair touch-pan-y"
        onPointerDown={event => selectNearest(event.clientX)}
        onPointerMove={event => selectNearest(event.clientX)}
        onPointerLeave={() => onActiveIndexChange(null)}
        onPointerCancel={() => onActiveIndexChange(null)}
      >
        {!masked && ticks.map(tick => (
          <span key={tick} aria-hidden="true" className="pointer-events-none absolute left-0 w-10 -translate-y-1/2 pr-2 text-right text-caption tabular-nums text-muted-foreground"
            style={{ top: `${y(tick) / HEIGHT * 100}%` }}>
            {compact.format(tick).replace('-', '−')}
          </span>
        ))}
        <div ref={plotRef} className="absolute inset-y-0 left-10 right-1.5">
          <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="size-full overflow-visible" role="img" aria-label={summary}>
            <defs>
              <clipPath id={`${clipId}-above`}><rect x="-10" y="-10" width={WIDTH + 20} height={Math.max(0, zero + 10)} /></clipPath>
              <clipPath id={`${clipId}-below`}><rect x="-10" y={zero} width={WIDTH + 20} height={Math.max(0, HEIGHT - zero + 10)} /></clipPath>
            </defs>
            {ticks.map(tick => (
              <line key={tick} x1="0" x2={WIDTH} y1={y(tick)} y2={y(tick)} stroke="var(--border)" strokeWidth="1"
                strokeOpacity={tick === 0 ? 1 : 0.6} vectorEffect="non-scaling-stroke" />
            ))}
            {cycles.slice(1).map(cycle => (
              <line key={cycle.start} x1={at(cycle.start) * WIDTH} x2={at(cycle.start) * WIDTH} y1="0" y2={HEIGHT}
                stroke="var(--border)" strokeOpacity="0.45" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {target !== null && (
              <line x1="0" x2={WIDTH} y1={y(target)} y2={y(target)} stroke="var(--muted-foreground)" strokeWidth="1.5"
                strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
            )}
            {before && (
              <path d={stepPath(before.points)} fill="none" stroke="var(--muted-foreground)" strokeOpacity="0.7" strokeWidth="1.5"
                strokeDasharray="4 4" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            )}
            {(['above', 'below'] as const).map(side => {
              const ink = side === 'above' ? color : 'var(--destructive)'
              return (
                <g key={side} clipPath={`url(#${clipId}-${side})`}>
                  <path d={`${balancePath} V${zero} H0 Z`} fill={ink} fillOpacity="0.1" />
                  <path d={balancePath} fill="none" stroke={ink} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </g>
              )
            })}
            {active && (
              <line x1={at(active.date) * WIDTH} x2={at(active.date) * WIDTH} y1="0" y2={HEIGHT} stroke="var(--muted-foreground)"
                strokeOpacity="0.6" strokeWidth="1" vectorEffect="non-scaling-stroke" />
            )}
          </svg>
          {/* HTML rather than SVG, so a stretched plot keeps the dot round. */}
          <span aria-hidden="true" className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
            style={{ left: `${at(marked.date) * 100}%`, top: `${y(marked.balance) / HEIGHT * 100}%`, backgroundColor: marked.balance < 0 ? 'var(--destructive)' : color }} />
          {target !== null && !masked && (
            <span aria-hidden="true" className="pointer-events-none absolute left-1 rounded bg-card/85 px-1 text-caption text-muted-foreground"
              style={{ top: `calc(${y(target) / HEIGHT * 100}% + 3px)` }}>
              Target <span className="tabular-nums">{formatCurrencyVal(target, currency)}</span>
            </span>
          )}
        </div>
      </ResponsiveChartFrame>
      <div aria-hidden="true" className="relative ml-10 mr-1.5 mt-2 h-4 text-caption text-muted-foreground">
        {cycles[0].isCurrent && todaySpan >= MIN_TODAY_SPAN_WIDE && (
          <span className={cn('absolute left-0 top-0', todaySpan < MIN_TODAY_SPAN && 'hidden @xl:block')}>Today</span>
        )}
        {labelled.map((cycle, index) => {
          const narrow = index % every === 0
          const wide = index % everyWide === 0
          return (narrow || wide) && (
            <span key={cycle.start} style={{ left: `${at(cycle.start) * 100}%` }}
              className={cn('absolute top-0 -translate-x-1/2 whitespace-nowrap', !narrow && 'hidden @xl:block', !wide && '@xl:hidden')}>
              {formatForecastDay(cycle.start)}
            </span>
          )
        })}
      </div>
    </div>
  )
}
