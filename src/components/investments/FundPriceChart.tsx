import { m, useReducedMotion } from 'framer-motion'
import type { InstrumentHistory } from '../../types'
import { datedAxisLabels, datedChartX, seriesBounds, seriesPaths, yAt } from '../../lib/chartSeries'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { ResponsiveChartFrame } from '../ui/ResponsiveChartFrame'

const WIDTH = 720
const HEIGHT = 200

/**
 * One fund's price over the chosen period, with the price the owner actually paid
 * drawn across it — the comparison that answers "am I up on this?" at a glance.
 */
export function FundPriceChart({ history, masked }: { history: InstrumentHistory; masked: boolean }) {
  const reduceMotion = useReducedMotion()
  const prices = history.points.map(point => point.price)
  const money = (value: number) => formatCurrencyVal(value, history.currency)

  if (prices.length < 2) {
    return (
      <p className="rounded-control inset-group p-4 text-caption text-muted-foreground">
        {prices.length === 0
          ? 'No prices were recorded in this period. Try a longer range.'
          : 'Only one price was recorded in this period. Try a longer range.'}
      </p>
    )
  }

  // Tracked on the price's own scale, not from zero: a fund moving between 400 and
  // 420 would otherwise draw as a flat line pinned to the top of the box.
  const bounds = seriesBounds([...prices, history.averageCostNative], false)
  const geometry = { width: WIDTH, height: HEIGHT, min: bounds.min, max: bounds.max }
  const dates = history.points.map(point => point.date)
  const xs = datedChartX(dates, WIDTH)
  const paths = seriesPaths(prices, xs, geometry)
  const axisLabels = datedAxisLabels(dates, xs, WIDTH)
  const first = prices[0]
  const last = prices[prices.length - 1]
  const change = last - first
  const changePercent = first === 0 ? undefined : (change / first) * 100
  // The drawn points are thinned on long ranges and can skip the day the price peaked.
  const low = history.lowPrice ?? Math.min(...prices)
  const high = history.highPrice ?? Math.max(...prices)
  const paidLine = history.averageCostNative === undefined ? undefined : yAt(history.averageCostNative, geometry)
  const paidComparison = history.averageCostNative === undefined ? undefined : last - history.averageCostNative
  const rising = change >= 0
  const summary = `${history.symbol} moved from ${money(first)} on ${history.points[0].date} to ${money(last)} on ${history.points[prices.length - 1].date}${changePercent === undefined ? '' : `, a change of ${changePercent.toFixed(1)} percent`}.`

  return (
    <section aria-labelledby="fund-price-title">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id="fund-price-title" className="text-label font-medium text-foreground">Price history</h3>
          <p className="mt-0.5 text-caption text-muted-foreground">
            One unit, in {history.currency}.
          </p>
        </div>
        <div className="shrink-0 text-right">
          <strong className={`block text-body font-semibold tabular-nums ${masked ? 'text-foreground' : rising ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {masked ? '••••' : `${rising ? '+' : '−'}${money(Math.abs(change))}`}
          </strong>
          <span className="text-caption text-muted-foreground">
            {changePercent === undefined ? 'over this period' : masked ? 'Change hidden over this period' : `${rising ? '+' : ''}${changePercent.toFixed(1)}% over this period`}
          </span>
        </div>
      </div>

      {/* "Over this period" measures from the start of the window, which is not the
          question most people are asking — they want the price against what they
          themselves paid. Both are shown so neither is mistaken for the other. */}
      {paidComparison !== undefined && (
        <p className="mt-2 text-caption text-muted-foreground">
          The latest price is{' '}
          <b className={masked ? 'text-foreground tabular-nums' : paidComparison >= 0 ? 'text-emerald-600 dark:text-emerald-400 tabular-nums' : 'text-red-600 dark:text-red-400 tabular-nums'}>
            {masked ? '••••' : `${money(Math.abs(paidComparison))} ${paidComparison >= 0 ? 'above' : 'below'}`}
          </b>{' '}
          what you paid on average.
        </p>
      )}

      <p className="sr-only">{masked ? 'Fund price history values are hidden.' : summary}</p>
      <ResponsiveChartFrame className={`mt-3 ${masked ? 'select-none blur-md' : ''}`} aria-hidden={masked}>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          className="h-full w-full overflow-visible"
          role="img"
          aria-label={masked ? 'Fund price history values hidden' : summary}
        >
          <m.path
            d={paths.area}
            fill="var(--ledger-purple-500)"
            fillOpacity={0.1}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
          />
          <m.path
            d={paths.stroke}
            fill="none"
            stroke="var(--ledger-purple-500)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
          />
          {paidLine !== undefined && (
            <line
              x1="0"
              x2={WIDTH}
              y1={paidLine}
              y2={paidLine}
              stroke="var(--ledger-pending-500)"
              strokeWidth="2"
              strokeDasharray="7 6"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
      </ResponsiveChartFrame>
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

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-caption font-medium text-muted-foreground">
        <span className="flex items-center gap-1.5"><i className="inline-block size-2 rounded-full ring-1 ring-background" style={{ backgroundColor: 'var(--ledger-purple-500)' }} /> Price</span>
        {history.averageCostNative !== undefined && (
          <span className="flex items-center gap-1.5"><i className="inline-block w-4 border-t-2 border-dashed border-amber-500 align-middle" /> What you paid on average</span>
        )}
        <span>Lowest <strong className="font-semibold text-foreground tabular-nums">{masked ? '••••' : money(low)}</strong></span>
        <span>Highest <strong className="font-semibold text-foreground tabular-nums">{masked ? '••••' : money(high)}</strong></span>
      </div>

      <div className="sr-only">
        <table>
          <caption>Price history for {history.symbol}</caption>
          <thead><tr><th>Date</th><th>Price</th></tr></thead>
          <tbody>
            {history.points.map(point => (
              <tr key={point.date}><td>{point.date}</td><td>{masked ? 'Hidden' : (point.price === undefined ? 'Unknown' : money(point.price))}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
