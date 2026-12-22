import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import type { CashFlowForecast } from '../../types'
import {
  buildForecastOutlook,
  FORECAST_FOCUSES,
  readForecast,
  type ForecastFocus,
  type ForecastVerdict,
} from '../../lib/forecastOutlook'
import { FORECAST_CYCLE_OPTIONS, clampCycles, formatForecastDate } from '../../lib/forecastScenario'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { Panel } from '../ui/Panel'
import { Tabs } from '../ui/Tabs'
import { ForecastOutlookChart } from './ForecastOutlookChart'

interface ForecastOutlookPanelProps {
  forecast: CashFlowForecast
  currency: string
  masked: boolean
  cycles: number
  onCyclesChange: (cycles: number) => void
  isUpdating: boolean
  onShowIncluded: () => void
}

const PANEL_ID = 'forecast-outlook-panel'

function VerdictLine({ verdict, currency }: { verdict: ForecastVerdict; currency: string }) {
  if (verdict.kind === 'clear') {
    return (
      <p className="flex items-start gap-2 text-body text-foreground">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
        Nothing goes below zero through {formatForecastDate(verdict.until)}.
      </p>
    )
  }
  const belowZero = verdict.kind === 'below-zero'
  return (
    <p className={cn('flex items-start gap-2 text-body', belowZero ? 'text-destructive' : 'text-foreground')}>
      <AlertTriangle className={cn('mt-0.5 size-4 shrink-0', !belowZero && 'text-warning')} aria-hidden="true" />
      <span>
        {verdict.kind === 'commitments-short'
          ? <>{verdict.bucket} is {formatCurrencyVal(verdict.gap, currency)} short of its commitments in {verdict.cycleLabel}.</>
          : verdict.alreadyThere
            ? <>{verdict.bucket} is below zero now.</>
            : <>{verdict.bucket} goes below zero on {formatForecastDate(verdict.date)}.</>}
      </span>
    </p>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-label font-medium text-foreground">{children}</dd>
    </div>
  )
}

/** Where the money ends up: one verdict, then one balance at a time over the days ahead. */
export function ForecastOutlookPanel({
  forecast, currency, masked, cycles: horizon, onCyclesChange, isUpdating, onShowIncluded,
}: ForecastOutlookPanelProps) {
  const [focus, setFocus] = useState<ForecastFocus>('Total')
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const { cycles, stabilityTargetReachedOn, stabilityPutBackOn } = forecast.forecast
  const reading = useMemo(() => readForecast(cycles), [cycles])
  const outlook = useMemo(() => buildForecastOutlook(cycles, focus), [cycles, focus])
  if (!outlook || !reading) return null

  const color = focus === 'Total' ? 'var(--chart-line)' : getCategoryChartColor(focus)
  const end = outlook.points[outlook.points.length - 1]
  const active = activeIndex === null || masked ? null : outlook.points[activeIndex] ?? null
  const shown = active ?? { ...end, balance: outlook.closing }
  const isStability = focus === 'Stability'
  const target = isStability && forecast.stabilityTarget > 0 ? forecast.stabilityTarget : null
  const owed = cycles[0].stabilityOwed ?? 0
  const money = (value: number) => formatCurrencyVal(value, currency)
  const summary = masked
    ? 'Forecast amounts are hidden.'
    : `${focus} goes from ${money(outlook.opening)} today to ${money(outlook.closing)} on ${formatForecastDate(end.date)}. Its lowest is ${money(outlook.lowest.balance)} on ${formatForecastDate(outlook.lowest.date)}.`

  return (
    <Panel as="section" aria-labelledby="forecast-outlook-title" className="@container min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="forecast-outlook-title" className="text-section text-foreground">Outlook</h2>
        <div className="ml-auto flex items-center gap-3">
          <span role="status" className="text-caption text-muted-foreground">{isUpdating ? 'Updating…' : ''}</span>
          <CustomSelect value={horizon} options={FORECAST_CYCLE_OPTIONS} ariaLabel="Cycles to forecast"
            onChange={value => onCyclesChange(clampCycles(value))} />
        </div>
      </div>

      {!masked && <VerdictLine verdict={reading.verdict} currency={currency} />}

      <Tabs
        variant="segmented"
        scrollable
        label="Balance to show"
        idPrefix="forecast-focus"
        value={focus}
        onValueChange={value => { setFocus(value); setActiveIndex(null) }}
        options={FORECAST_FOCUSES.map(value => ({
          value,
          panelId: PANEL_ID,
          label: !masked && value !== 'Total' && reading.belowZero.includes(value)
            ? <>{value}<span className="size-1.5 rounded-full bg-destructive" aria-hidden="true" /><span className="sr-only">, goes below zero</span></>
            : value,
        }))}
      />

      <div id={PANEL_ID} role="tabpanel" aria-labelledby={`forecast-focus-${focus}`} className="space-y-4">
        <div className="flex flex-col gap-4 @xl:flex-row @xl:items-end @xl:justify-between">
          {/* The headline doubles as the chart's readout, so scrubbing never covers the line. */}
          <div className="min-w-0">
            <p className="text-label text-muted-foreground">{focus} on {formatForecastDate(shown.date)}</p>
            <AmountText value={shown.balance} currency={currency} isMasked={masked} className="text-title text-foreground" />
            {!masked && (
              <p className="truncate text-caption text-muted-foreground">
                {active
                  ? active.changes.join(', ') || 'No change that day'
                  : <><AmountText value={outlook.change} currency={currency} signDisplay="always" /> from today</>}
              </p>
            )}
          </div>
          {!masked && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 @md:flex @md:flex-wrap @xl:justify-end">
              <Fact label="Lowest">
                <AmountText value={outlook.lowest.balance} currency={currency} className={outlook.lowest.balance < 0 ? 'text-destructive' : undefined} />
                <span className="block text-caption font-normal text-muted-foreground">{formatForecastDate(outlook.lowest.date)}</span>
              </Fact>
              {outlook.hasCommitments && (
                <Fact label="After commitments">
                  <AmountText value={active ? active.free : end.free} currency={currency}
                    className={(active ? active.free : end.free) < 0 ? 'text-destructive' : undefined} />
                </Fact>
              )}
              {target !== null && (
                <Fact label="Reaches target">
                  {cycles[0].opening.Stability >= target
                    ? 'Already there'
                    : stabilityTargetReachedOn ? formatForecastDate(stabilityTargetReachedOn) : 'Not in this period'}
                </Fact>
              )}
              {isStability && (owed > 0 || stabilityPutBackOn) && (
                <Fact label="All put back">{stabilityPutBackOn ? formatForecastDate(stabilityPutBackOn) : 'Not in this period'}</Fact>
              )}
            </dl>
          )}
        </div>

        <ForecastOutlookChart outlook={outlook} cycles={cycles} color={color} target={target} summary={summary} currency={currency}
          masked={masked} activeIndex={masked ? null : activeIndex} onActiveIndexChange={setActiveIndex} />
      </div>

      <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        {outlook.hasCommitments && !masked && (
          <p className="mr-auto flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />Balance</span>
            <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 rounded-full opacity-45" style={{ backgroundColor: color }} aria-hidden="true" />After commitments</span>
          </p>
        )}
        <Button type="button" variant="tertiary" size="sm" aria-haspopup="dialog" onClick={onShowIncluded} className="-mr-2">
          <Info className="size-4" aria-hidden="true" /> What’s included
        </Button>
      </div>
    </Panel>
  )
}
