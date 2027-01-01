import { useEffect, useRef, useState } from 'react'
import { m, useReducedMotion } from 'framer-motion'
import { Loader2 } from 'lucide-react'
import type { InvestmentPortfolio, InvestmentRange } from '../../types'
import { datedAxisLabels, datedChartX, formatCompactAxisValue, nearestDatedChartIndex, niceRangeTicks, readoutDate, seriesPaths, yAt } from '../../lib/chartSeries'
import { chartRanges } from '../../lib/investmentChartRanges'
import { hasOnlyManualUnpricedHoldings } from '../../lib/investmentMarketValue'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { Button } from '../ui/Button'
import { ChartPointReadout } from '../ui/ResponsiveChartFrame'
import { figureTone } from './figureTone'

const money = (value: number, currency: string) =>
  formatCurrencyVal(value, currency)

/** The line behind the headline: value against money put in. It sits inside the summary card. */
export function ValueChart({ portfolio, masked, range, isFetching, onRangeChange }: {
  portfolio: InvestmentPortfolio
  masked: boolean
  range: InvestmentRange
  isFetching?: boolean
  onRangeChange: (value: InvestmentRange) => void
}) {
  const reduceMotion = useReducedMotion()
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  useEffect(() => {
    setHoveredIndex(null)
  }, [range, portfolio.chart.length, masked])
  const activeHoveredIndex = hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < portfolio.chart.length
    ? hoveredIndex
    : null
  const width = 720
  const height = 240
  const ticks = niceRangeTicks(portfolio.chart.flatMap(point => [point.totalValue, point.netDeposits]))
  const geometry = { width, height, padding: 0, min: ticks[0], max: ticks[ticks.length - 1] }
  const positions = datedChartX(portfolio.chart.map(point => point.date), width)
  const y = (value: number) => yAt(value, geometry)
  const total = seriesPaths(portfolio.chart.map(point => point.totalValue), positions, geometry)
  const deposits = seriesPaths(portfolio.chart.map(point => point.netDeposits), positions, geometry)
  const axisLabels = datedAxisLabels(portfolio.chart.map(point => point.date), positions, width)
  const latest = portfolio.chart.at(-1)
  // Any currency ever held, not just today's: a closed foreign position still shapes past points.
  const home = portfolio.appCurrency.toUpperCase()
  const heldAbroad = [
    ...portfolio.instruments.map(value => value.currency),
    ...portfolio.cashBalances.map(value => value.currency),
    ...(portfolio.summary.currencies ?? []).map(value => value.currency),
  ].some(value => value.toUpperCase() !== home)
  const hasAnyMarketValue = portfolio.chart.some(point => point.totalValue !== undefined)
  const hasPlot = !portfolio.chartUnavailableOffline && portfolio.chart.length > 0 && hasAnyMarketValue
  const manualOnlyUnpriced = hasOnlyManualUnpricedHoldings(portfolio.holdings, portfolio.instruments)
  const selectNearest = (clientX: number) => {
    if (!svgRef.current || portfolio.chart.length === 0 || masked) return
    setHoveredIndex(nearestDatedChartIndex(svgRef.current, clientX, positions))
  }
  const latestTotalIndex = portfolio.chart.findLastIndex(point => point.totalValue !== undefined)
  const totalDotIndex = activeHoveredIndex !== null ? activeHoveredIndex : latestTotalIndex
  const totalDotValue = totalDotIndex >= 0 ? portfolio.chart[totalDotIndex]?.totalValue : undefined
  const activeTotalDot = totalDotIndex >= 0 && totalDotValue !== undefined
    ? { x: positions[totalDotIndex], y: y(totalDotValue) }
    : null
  const depositDotValue = activeHoveredIndex !== null ? portfolio.chart[activeHoveredIndex]?.netDeposits : undefined
  const activeDepositDot = activeHoveredIndex !== null && depositDotValue !== undefined
    ? { x: positions[activeHoveredIndex], y: y(depositDotValue) }
    : null
  const hoveredPoint = activeHoveredIndex !== null ? portfolio.chart[activeHoveredIndex] : undefined
  const hoveredDiff = hoveredPoint?.totalValue !== undefined && hoveredPoint?.netDeposits !== undefined
    ? hoveredPoint.totalValue - hoveredPoint.netDeposits
    : undefined
  const summary = latest
    ? `Latest total portfolio value: ${masked || latest.totalValue === undefined ? 'hidden or incomplete' : money(latest.totalValue, portfolio.appCurrency)}; money put in ${masked || latest.netDeposits === undefined ? 'hidden or incomplete' : money(latest.netDeposits, portfolio.appCurrency)}.`
    : 'No chart data is available.'

  return (
    <section aria-label="Value over time" className="min-w-0">
      <div className={cn('flex gap-2.5', hasPlot ? 'flex-col-reverse @xl:flex-row @xl:items-center @xl:justify-between' : 'justify-start @4xl:justify-end')}>
        {hasPlot && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="inline-block size-2 rounded-full" style={{ backgroundColor: 'var(--ledger-purple-500)' }} />
              Total value
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i aria-hidden="true" className="inline-block w-3.5 border-t-2 border-dashed" style={{ borderColor: 'var(--ledger-pending-500)' }} />
              Money put in
            </span>
          </div>
        )}
        {/* One scrolling line of ranges: seven pills wrapped onto two rows on a phone. */}
        <div className="no-scrollbar flex max-w-full gap-0.5 self-start overflow-x-auto rounded-full bg-surface-2 p-1 @xl:self-auto" role="group" aria-label="Chart range">
          {chartRanges.map(item => (
            <Button
              key={item.value}
              type="button"
              variant="tertiary"
              size="sm"
              onClick={() => onRangeChange(item.value)}
              className={cn(
                'min-w-11 shrink-0 px-2.5 lg:min-h-7 lg:min-w-0 lg:px-2.5',
                range === item.value
                  ? 'bg-card text-foreground shadow-xs ring-1 ring-border/60 hover:bg-card dark:bg-surface-3 dark:ring-transparent dark:hover:bg-surface-3'
                  : 'text-muted-foreground hover:bg-transparent hover:text-foreground',
              )}
              aria-pressed={range === item.value}
            >
              {item.label}
            </Button>
          ))}
        </div>
      </div>
      <p className="sr-only">{summary}</p>
      {portfolio.chartUnavailableOffline ? (
        <div className="mt-4 flex h-32 items-center justify-center rounded-control inset-group px-4 text-center text-label text-muted-foreground">This range is not saved on this device. It loads when you are back online.</div>
      ) : portfolio.chart.length === 0 ? (
        <div className="mt-4 flex h-32 items-center justify-center rounded-control inset-group px-4 text-center text-label text-muted-foreground">Add some activity to start the history.</div>
      ) : !hasAnyMarketValue ? (
        <div className="mt-4 flex min-h-32 flex-col items-center justify-center gap-1 rounded-control inset-group px-4 py-5 text-center">
          <span className="text-label font-medium text-foreground">Chart unavailable</span>
          <span className="max-w-xs text-caption text-muted-foreground">
            {manualOnlyUnpriced
              ? 'Manual investments do not receive automatic price updates.'
              : 'Some prices are missing. Try "Update prices" or check the investment\'s market-data mapping.'}
          </span>
        </div>
      ) : (
        <div className="relative mt-3 sm:mt-4">
          {isFetching && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <span className="flex items-center gap-2 rounded-full bg-card px-3.5 py-1.5 text-caption font-medium text-muted-foreground shadow-(--app-shadow-overlay)">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Loading…
              </span>
            </div>
          )}
          <div
            className={cn(
              'relative h-36 w-full min-w-0 cursor-crosshair touch-pan-y overflow-visible transition-[filter,opacity] duration-200 sm:h-48 lg:h-46',
              masked ? 'pointer-events-none select-none blur-md' : isFetching && 'pointer-events-none opacity-50',
            )}
            aria-hidden={masked}
            onPointerDown={event => selectNearest(event.clientX)}
            onPointerMove={event => selectNearest(event.clientX)}
            onPointerLeave={() => setHoveredIndex(null)}
            onPointerCancel={() => setHoveredIndex(null)}
          >
            {!masked && ticks.map(tick => (
              <span
                key={tick}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 w-10 -translate-y-1/2 pr-2.5 text-right text-caption tabular-nums text-muted-foreground"
                style={{ top: `${(y(tick) / height) * 100}%` }}
              >
                {formatCompactAxisValue(tick)}
              </span>
            ))}
            {/* Stretches to the column width without letterboxing; strokes stay uniform and HTML markers stay round. */}
            <div className="absolute inset-y-0 left-10 right-1.5">
              <svg
                ref={svgRef}
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="none"
                className="size-full overflow-visible"
                role="img"
                aria-label={summary}
              >
                {ticks.map(tick => (
                  <line
                    key={tick}
                    x1="0"
                    x2={width}
                    y1={y(tick)}
                    y2={y(tick)}
                    stroke="var(--border)"
                    strokeOpacity={tick === ticks[0] ? 0.85 : 0.55}
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                <m.path
                  key={`investment-area-${range}`}
                  d={total.area}
                  fill="var(--ledger-purple-500)"
                  fillOpacity={0.08}
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4 }}
                />
                <m.path
                  key={`investment-deposits-${range}`}
                  d={deposits.stroke}
                  fill="none"
                  stroke="var(--ledger-pending-500)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4, delay: 0.06 }}
                />
                <m.path
                  key={`investment-total-${range}`}
                  d={total.stroke}
                  fill="none"
                  stroke="var(--ledger-purple-500)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4 }}
                />
                {activeHoveredIndex !== null && (
                  <line
                    x1={positions[activeHoveredIndex]}
                    x2={positions[activeHoveredIndex]}
                    y1="0"
                    y2={height}
                    stroke="var(--muted-foreground)"
                    strokeOpacity="0.55"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>
              {activeDepositDot && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                  style={{
                    left: `${(activeDepositDot.x / width) * 100}%`,
                    top: `${(activeDepositDot.y / height) * 100}%`,
                    backgroundColor: 'var(--ledger-pending-500)',
                  }}
                />
              )}
              {activeTotalDot && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                  style={{
                    left: `${(activeTotalDot.x / width) * 100}%`,
                    top: `${(activeTotalDot.y / height) * 100}%`,
                    backgroundColor: 'var(--ledger-purple-500)',
                  }}
                />
              )}
            </div>
          </div>
          {/* A long range spans years; without dates under it the line could be any period. */}
          <div aria-hidden="true" className={cn('relative ml-10 mr-1.5 mt-2 h-4', masked && 'invisible')}>
            {axisLabels.map((label, position) => (
              <span
                key={label.index}
                className={cn(
                  'absolute top-0 whitespace-nowrap text-caption tabular-nums text-muted-foreground',
                  position === 0 ? 'translate-x-0' : position === axisLabels.length - 1 ? '-translate-x-full' : '-translate-x-1/2',
                )}
                style={{ left: `${label.at * 100}%` }}
              >
                {label.text}
              </span>
            ))}
          </div>
          {/* The footnote and the point being scrubbed share one aligned footer slot below the plot. */}
          <ChartPointReadout className={cn('ml-10 mt-1.5', heldAbroad ? 'min-h-8 sm:min-h-6' : 'min-h-6')}>
            {!masked && !isFetching && hoveredPoint ? (
              <>
                <b className="font-medium text-foreground">{readoutDate(hoveredPoint.date)}</b>
                <span className="font-semibold text-accent-ink">
                  {hoveredPoint.totalValue === undefined ? 'Incomplete' : money(hoveredPoint.totalValue, portfolio.appCurrency)}
                </span>
                <span>
                  Put in {hoveredPoint.netDeposits === undefined ? 'incomplete' : money(hoveredPoint.netDeposits, portfolio.appCurrency)}
                </span>
                {hoveredDiff !== undefined && (
                  <span className={cn('font-medium', figureTone(hoveredDiff))}>
                    {hoveredDiff > 0 ? '+' : ''}{money(hoveredDiff, portfolio.appCurrency)}
                  </span>
                )}
              </>
            ) : heldAbroad ? (
              <span>Past values are converted at today’s exchange rates. The line also reflects money added and withdrawn.</span>
            ) : null}
          </ChartPointReadout>
        </div>
      )}
      {/* Screen-reader copy of the constant-currency note since ChartPointReadout is aria-hidden. */}
      {heldAbroad && hasPlot && (
        <p className="sr-only">Past values are converted at today’s exchange rates. The line also reflects money added and withdrawn.</p>
      )}
      <div className="sr-only">
        <table>
          <caption>Portfolio value chart data</caption>
          <thead><tr><th>Date</th><th>Total value</th><th>Money put in</th></tr></thead>
          <tbody>{portfolio.chart.map(point => <tr key={point.date}><td>{point.date}</td><td>{masked ? 'Hidden' : (point.totalValue === undefined ? 'Unknown' : money(point.totalValue, portfolio.appCurrency))}</td><td>{masked ? 'Hidden' : (point.netDeposits === undefined ? 'Unknown' : money(point.netDeposits, portfolio.appCurrency))}</td></tr>)}</tbody>
        </table>
      </div>
    </section>
  )
}
