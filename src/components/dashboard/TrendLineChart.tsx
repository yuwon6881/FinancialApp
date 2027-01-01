import { m, useReducedMotion } from 'framer-motion'
import { useMemo, useRef, useState } from 'react'
import type { CategorySummary, DashboardData, SavingsGoalFundingBucket } from '../../types'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { nearestDatedChartIndex } from '../../lib/chartSeries'
import { TREND_PLOT, trendAxisLabels, trendChanges, trendPointLabel, trendPositions, trendZeroLine } from '../../lib/growthTrendChart'
import { SAVINGS_GOAL_FUNDING_BUCKETS } from '../../lib/ledgerCategories'
import { useAppPrefs } from '../../contexts/AppContext'
import { AmountText } from '../ui/AmountText'
import { SectionHeader } from '../ui/SectionHeader'
import { ReportSegmented } from '../reports/ReportSegmented'
import { ChartPointReadout, ResponsiveChartFrame } from '../ui/ResponsiveChartFrame'
import { panelClass } from '../ui/panelStyles'

type TrendRange = '3month' | '6month' | 'yearly' | 'all'

const RANGE_OPTIONS = [
  { value: '3month', label: '3 cycles', ariaLabel: 'Last 3 cycles' },
  { value: '6month', label: '6 cycles', ariaLabel: 'Last 6 cycles' },
  { value: 'yearly', label: 'Year', ariaLabel: 'Full year' },
  { value: 'all', label: 'All', ariaLabel: 'All time' },
] as const
const BUCKET_OPTIONS = SAVINGS_GOAL_FUNDING_BUCKETS.map(bucket => ({ value: bucket, label: bucket }))

const buildSmoothSpline = (positions: Array<{ x: number; y: number }>) => {
  if (positions.length === 0) return ''
  if (positions.length === 1) return `M ${positions[0].x},${positions[0].y}`
  if (positions.length === 2) return `M ${positions[0].x},${positions[0].y} L ${positions[1].x},${positions[1].y}`

  let d = `M ${positions[0].x.toFixed(1)},${positions[0].y.toFixed(1)}`
  for (let i = 0; i < positions.length - 1; i++) {
    const p0 = positions[i === 0 ? 0 : i - 1]
    const p1 = positions[i]
    const p2 = positions[i + 1]
    const p3 = positions[i + 2 < positions.length ? i + 2 : i + 1]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`
  }
  return d
}

/** One bucket's balance over time: the line, then the same points cycle by cycle with what each one changed. */
export function TrendLineChart({ dashboardData, categories }: {
  dashboardData: DashboardData | null
  /** What each bucket holds in the selected cycle. */
  categories: ReadonlyArray<Pick<CategorySummary, 'name' | 'remaining'>>
}) {
  const reduceMotion = useReducedMotion()
  const prefs = useAppPrefs()
  const { currency, formatSensitive } = prefs
  const hideSensitive = prefs.maskPassiveFinancialFigures ?? prefs.hideSensitive
  const [range, setRange] = useState<TrendRange>('yearly')
  const [pickedBucket, setPickedBucket] = useState<SavingsGoalFundingBucket>('Growth')
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  // Figures saved before the server sent every bucket know Growth alone, so there is nothing to pick.
  const hasEveryBucket = [
    dashboardData?.trendPoints, dashboardData?.last3TrendPoints, dashboardData?.last6TrendPoints, dashboardData?.allTimeTrendPoints,
  ].every(series => (series ?? []).every(point => point.balances))
  const bucket = hasEveryBucket ? pickedBucket : 'Growth'
  const color = getCategoryChartColor(bucket)
  const balance = categories.find(category => category.name === bucket)?.remaining ?? 0
  const points = useMemo(() => {
    const series = (range === '3month'
      ? dashboardData?.last3TrendPoints
      : range === '6month'
        ? dashboardData?.last6TrendPoints
        : range === 'all'
          ? dashboardData?.allTimeTrendPoints
          : dashboardData?.trendPoints) ?? []
    return series.map(point => ({ ...point, balance: point.balances?.[bucket] ?? point.balance }))
  }, [dashboardData, range, bucket])

  const positions = useMemo(() => trendPositions(points), [points])
  const axisLabels = useMemo(() => trendAxisLabels(points, positions), [points, positions])
  const zeroLine = useMemo(() => trendZeroLine(points), [points])
  const splinePath = useMemo(() => buildSmoothSpline(positions), [positions])
  const fillPath = useMemo(() => {
    if (positions.length <= 1) return ''
    return `${splinePath} L ${positions[positions.length - 1].x.toFixed(1)},${zeroLine.toFixed(1)} L ${positions[0].x.toFixed(1)},${zeroLine.toFixed(1)} Z`
  }, [splinePath, positions, zeroLine])

  // Below zero is the one balance that is coloured, and only while the figure itself shows.
  const amountTone = (value: number) => !hideSensitive && value < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground'
  const rangeLabel = range === '3month' ? 'the last 3 cycles' : range === '6month' ? 'the last 6 cycles' : range === 'all' ? 'all time' : 'the full year'
  const chartSummary = points.length > 0
    ? `${bucket} balance over ${rangeLabel}, from ${trendPointLabel(points[0])} at ${formatSensitive(points[0].balance)} to ${trendPointLabel(points[points.length - 1])} at ${formatSensitive(points[points.length - 1].balance)}.`
    : `No ${bucket} history in this range yet.`
  const isYearEndSeries = range === 'all' && points.length > 2 && points.slice(0, -1).every(point => point.cycleKey?.endsWith('-12'))
  const footerLabel = range === '3month'
    ? 'Last 3 cycles'
    : range === '6month'
      ? 'Last 6 cycles'
      : range === 'all'
        ? points.length > 0
          ? `Since ${trendPointLabel(points[0])}${isYearEndSeries ? ', one point per year-end' : ''}`
          : 'All time'
        : `${dashboardData?.setting.selectedYear || new Date().getFullYear()} full year`

  const selectNearest = (clientX: number) => {
    if (!svgRef.current || points.length === 0) return
    setHoveredIndex(nearestDatedChartIndex(svgRef.current, clientX, positions.map(position => position.x)))
  }

  return (
    <div className="grid min-w-0 gap-8 @4xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl:gap-6">
    <section id="report-section-growth" aria-labelledby="report-growth-heading" className="flex min-w-0 flex-col gap-3">
      <SectionHeader
        titleId="report-growth-heading"
        title={`${bucket} over time`}
        description={`What ${bucket} held at the end of each cycle.`}
      />
      <div className={cn(panelClass, 'p-4 sm:p-5')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {hasEveryBucket && (
            <ReportSegmented label="Bucket" value={bucket} onChange={next => { setPickedBucket(next); setHoveredIndex(null) }} options={BUCKET_OPTIONS} className="max-sm:w-full" />
          )}
          <ReportSegmented label="Trend range" value={range} onChange={next => { setRange(next); setHoveredIndex(null) }} options={RANGE_OPTIONS} className="ml-auto max-sm:w-full" />
        </div>
        <div className="mt-4 min-w-0">
          <p className="text-label text-muted-foreground">Balance</p>
          <AmountText value={balance} currency={currency} isMasked={hideSensitive} className={cn('mt-0.5 text-title', amountTone(balance))} />
        </div>
        {hideSensitive && <p className="sr-only">{bucket} balances are hidden.</p>}
        <ResponsiveChartFrame
          density="compact"
          aria-hidden={hideSensitive || undefined}
          onMouseMove={event => selectNearest(event.clientX)}
          onMouseLeave={() => setHoveredIndex(null)}
          onTouchStart={event => selectNearest(event.touches[0].clientX)}
          onTouchMove={event => selectNearest(event.touches[0].clientX)}
          className={`mt-2 flex cursor-pointer flex-col justify-end ${hideSensitive ? 'blur-xs pointer-events-none' : ''}`}
        >
          {splinePath ? (
            <>
              <svg ref={svgRef} role="img" aria-label={chartSummary} className="h-full w-full overflow-visible" viewBox="0 0 500 120">
                {/* Drawn only for a bucket that has been overdrawn: everywhere else zero is the floor. */}
                {zeroLine < TREND_PLOT.bottom && (
                  <line x1={TREND_PLOT.left} x2={TREND_PLOT.right} y1={zeroLine} y2={zeroLine} className="stroke-foreground/25" strokeWidth="1" aria-hidden="true" />
                )}
                {hoveredIndex !== null && positions[hoveredIndex] && (
                  <line
                    x1={positions[hoveredIndex].x}
                    x2={positions[hoveredIndex].x}
                    y1={TREND_PLOT.top}
                    y2={TREND_PLOT.bottom}
                    stroke={color}
                    strokeWidth="1.5"
                    strokeDasharray="3 3"
                    strokeOpacity="0.5"
                    aria-hidden="true"
                  />
                )}
                {points.length > 1 && fillPath && <m.path
                  key={`fill-${bucket}-${range}`}
                  d={fillPath}
                  fill={color}
                  fillOpacity={0.1}
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: reduceMotion ? 0 : 0.4, ease: 'easeInOut' }}
                />}
                {points.length > 1 && <m.path
                  key={`line-${bucket}-${range}`}
                  d={splinePath}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: reduceMotion ? 0 : 0.4, ease: 'easeInOut' }}
                />}
                {positions.map((position, index) => {
                  const isHovered = hoveredIndex === index
                  const point = points[index]
                  return (
                    <m.circle
                      key={`${bucket}-${range}-${point?.cycleKey || point?.month || index}-${index}`}
                      cx={position.x}
                      cy={position.y}
                      r={isHovered ? 4.5 : 2.75}
                      fill={color}
                      className={isHovered ? 'stroke-card stroke-2' : undefined}
                      initial={reduceMotion ? false : { scale: 0, opacity: 0 }}
                      animate={{ scale: isHovered ? 1.3 : 1, opacity: 1 }}
                      transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut', delay: reduceMotion ? 0 : index * 0.03 }}
                      aria-hidden="true"
                    />
                  )
                })}
              </svg>
            </>
          ) : (
            <div className="grid h-full place-items-center pb-6 text-center text-caption text-muted-foreground">
              No {bucket} history {range === 'all' || range === 'yearly' ? 'in this range' : 'for these cycles'} yet.
            </div>
          )}
        </ResponsiveChartFrame>
        {/* Placed at each point's own x, so a thinned or uneven series still lines up with its
            dots; only a handful of labels are drawn so they never crowd at 320px. */}
        <div aria-hidden="true" className="relative mt-1.5 h-4">
          {axisLabels.map(label => (
            <span
              key={label.index}
              className="absolute top-0 -translate-x-1/2 whitespace-nowrap text-caption text-muted-foreground first:translate-x-0 last:-translate-x-full"
              style={{ left: `${(label.x / 500) * 100}%` }}
            >
              {label.text}
            </span>
          ))}
        </div>
        <ChartPointReadout>
          {!hideSensitive && hoveredIndex !== null && points[hoveredIndex] && (
            <>
              <b>{trendPointLabel(points[hoveredIndex])}</b>
              <span className="font-semibold text-foreground">{formatCurrencyVal(points[hoveredIndex].balance, currency)}</span>
            </>
          )}
        </ChartPointReadout>
        <p className="pt-3 text-caption text-muted-foreground">{footerLabel}</p>
      </div>
    </section>

    {/* The chart answers a pointer only, so this is also where a keyboard or screen reader gets its points. */}
    {points.length > 0 && (
      <section aria-labelledby="report-months-heading" className="flex min-w-0 flex-col gap-3">
        <SectionHeader
          titleId="report-months-heading"
          title={isYearEndSeries ? 'Year by year' : 'Month by month'}
          description={`What ${bucket} held, and how much it changed.`}
        />
        <div className={cn(panelClass, 'px-4 py-2 sm:px-5')}>
          <table className="w-full text-label tabular-nums">
            <thead className="text-caption text-muted-foreground">
              <tr className="h-9">
                <th scope="col" className="text-left font-normal">Cycle</th>
                <th scope="col" className="text-right font-normal">Balance</th>
                <th scope="col" className="text-right font-normal">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 border-t border-border/60">
              {trendChanges(points).map(({ point, change }) => (
                <tr key={point.cycleKey || point.month} className="h-11 lg:h-10">
                  <th scope="row" className="text-left font-medium text-foreground">{trendPointLabel(point)}</th>
                  <td className={cn('text-right', amountTone(point.balance))}><AmountText value={point.balance} currency={currency} isMasked={hideSensitive} /></td>
                  <td className="text-right text-muted-foreground">
                    {change === null ? '—' : <AmountText value={change} currency={currency} isMasked={hideSensitive} signDisplay={change === 0 ? 'auto' : 'always'} tone="positive" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )}
    </div>
  )
}
