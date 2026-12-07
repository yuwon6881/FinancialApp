import { useRef, useState } from 'react'
import { m, useReducedMotion } from 'framer-motion'
import { Loader2 } from 'lucide-react'
import type { InvestmentPortfolio, InvestmentRange } from '../../types'
import { datedAxisLabels, datedChartX, nearestDatedChartIndex, readoutDate, seriesBounds, seriesPaths, yAt } from '../../lib/chartSeries'
import { chartRanges } from '../../lib/investmentChartRanges'
import { hasOnlyManualUnpricedHoldings } from '../../lib/investmentMarketValue'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { Button } from '../ui/Button'
import { ChartPointReadout, ResponsiveChartFrame } from '../ui/ResponsiveChartFrame'
import { panelClass } from '../ui/panelStyles'

export type { AllocationFilter } from '../../lib/investmentHoldingFilter'


const money = (value: number, currency: string) =>
  formatCurrencyVal(value, currency)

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
  const width = 720
  const height = 240
  const bounds = seriesBounds(portfolio.chart.flatMap(point => [point.totalValue, point.netDeposits]))
  const geometry = { width, height, min: bounds.min, max: bounds.max }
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
  const manualOnlyUnpriced = hasOnlyManualUnpricedHoldings(portfolio.holdings, portfolio.instruments)
  const selectNearest = (clientX: number) => {
    if (!svgRef.current || portfolio.chart.length === 0 || masked) return
    setHoveredIndex(nearestDatedChartIndex(svgRef.current, clientX, positions))
  }
  const summary = latest
    ? `Latest total portfolio value: ${masked || latest.totalValue === undefined ? 'hidden or incomplete' : money(latest.totalValue, portfolio.appCurrency)}; money put in ${masked || latest.netDeposits === undefined ? 'hidden or incomplete' : money(latest.netDeposits, portfolio.appCurrency)}.`
    : 'No chart data is available.'

  return (
    <section aria-labelledby="value-chart-title" className={cn(panelClass, 'min-w-0 p-5 sm:p-6')}>
      <div className="flex flex-col gap-3 @container sm:flex-row sm:items-center sm:justify-between">
        <h2 id="value-chart-title" className="text-section text-foreground">Portfolio value</h2>
        {/* One scrolling line of ranges: seven pills wrapped onto two rows on a phone. */}
        <div className="no-scrollbar -mx-1 flex max-w-full gap-0.5 self-start overflow-x-auto rounded-full bg-surface-2 p-1 sm:mx-0" role="group" aria-label="Chart range">
          {chartRanges.map(item => (
            <Button
              key={item.value}
              type="button"
              variant="tertiary"
              size="sm"
              onClick={() => onRangeChange(item.value)}
              className={`shrink-0 px-2.5 sm:px-3 ${range === item.value ? 'bg-card text-foreground shadow-xs hover:bg-card dark:bg-surface-3' : 'text-muted-foreground hover:text-foreground'}`}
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
        <div className="relative mt-5">
          {isFetching && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
              <span className="flex items-center gap-2 rounded-full bg-card px-3.5 py-1.5 text-caption font-medium text-muted-foreground shadow-(--app-shadow-overlay)">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> Loading…
              </span>
            </div>
          )}
          <ResponsiveChartFrame
            className={`relative cursor-crosshair ${masked ? 'select-none blur-md pointer-events-none transition-[filter,opacity] duration-200' : isFetching ? 'pointer-events-none opacity-50 transition-[filter,opacity] duration-200' : 'transition-[filter,opacity] duration-200'}`}
            aria-hidden={masked}
            onMouseMove={event => selectNearest(event.clientX)}
            onMouseLeave={() => setHoveredIndex(null)}
            onTouchStart={event => selectNearest(event.touches[0].clientX)}
            onTouchMove={event => selectNearest(event.touches[0].clientX)}
          >
            <svg ref={svgRef} viewBox={`0 0 ${width} ${height}`} className="h-full w-full overflow-visible" role="img" aria-label={summary}>
              <m.path
                key={`investment-area-${range}`}
                d={total.area}
                fill="var(--ledger-purple-500)"
                fillOpacity={0.1}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.45 }}
              />
              <m.path key={`investment-total-${range}`} d={total.stroke} fill="none" stroke="var(--ledger-purple-500)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.45 }} />
              <m.path key={`investment-deposits-${range}`} d={deposits.stroke} fill="none" stroke="var(--ledger-pending-500)" strokeWidth="2" strokeDasharray="7 6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.45, delay: 0.08 }} />
              {hoveredIndex !== null && portfolio.chart[hoveredIndex]?.totalValue !== undefined && (
                <>
                  <line x1={positions[hoveredIndex]} x2={positions[hoveredIndex]} y1="0" y2={height} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
                  <circle cx={positions[hoveredIndex]} cy={y(portfolio.chart[hoveredIndex].totalValue!)} r="5" fill="var(--ledger-purple-500)" stroke="var(--card)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
                </>
              )}
            </svg>
          </ResponsiveChartFrame>
          {/* A long range spans years; without dates under it the line could be any period. */}
          <div aria-hidden="true" className={cn('relative mt-1.5 h-4', masked && 'invisible')}>
            {axisLabels.map((label, position) => (
              <span
                key={label.index}
                className={cn(
                  'absolute top-0 whitespace-nowrap text-caption text-muted-foreground',
                  position === 0 ? 'translate-x-0' : position === axisLabels.length - 1 ? '-translate-x-full' : '-translate-x-1/2',
                )}
                style={{ left: `${label.at * 100}%` }}
              >
                {label.text}
              </span>
            ))}
          </div>
          <ChartPointReadout>
            {!masked && !isFetching && hoveredIndex !== null && portfolio.chart[hoveredIndex] && (
              <>
                <b>{readoutDate(portfolio.chart[hoveredIndex].date)}</b>
                <span className="font-semibold text-accent-ink">
                  {portfolio.chart[hoveredIndex].totalValue === undefined ? 'Incomplete' : money(portfolio.chart[hoveredIndex].totalValue!, portfolio.appCurrency)}
                </span>
                <span>
                  Put in {portfolio.chart[hoveredIndex].netDeposits === undefined ? 'incomplete' : money(portfolio.chart[hoveredIndex].netDeposits!, portfolio.appCurrency)}
                </span>
              </>
            )}
          </ChartPointReadout>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-4 text-caption font-medium text-muted-foreground">
        <span><i className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: 'var(--ledger-purple-500)' }} /> Total value</span>
        <span><i className="mr-1 inline-block w-4 border-t-2 border-dashed border-amber-500 align-middle" /> Money put in</span>
      </div>
      {/* Every point uses today's rate (constant currency), so a past point is not the figure
          seen on that day. Said only when something has been held in another currency. */}
      {heldAbroad && <p className="mt-1.5 text-caption text-muted-foreground">Past values are converted at today’s exchange rates. The line also reflects money added and withdrawn.</p>}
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
