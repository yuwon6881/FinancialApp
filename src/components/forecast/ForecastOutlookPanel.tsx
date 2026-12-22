import { useMemo, useState } from 'react'
import type { CashFlowForecast } from '../../types'
import { buildForecastOutlook, readForecast, type ForecastFocus } from '../../lib/forecastOutlook'
import { formatForecastDate } from '../../lib/forecastScenario'
import { formatCurrencyVal } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { Panel } from '../ui/Panel'
import { ForecastBalanceList } from './ForecastBalanceList'
import { focusColor } from './forecastColors'
import { ForecastGaps } from './ForecastGaps'
import { ForecastHeadline } from './ForecastHeadline'
import { ForecastOutlookChart } from './ForecastOutlookChart'

interface ForecastOutlookPanelProps {
  forecast: CashFlowForecast
  currency: string
  masked: boolean
  focus: ForecastFocus
  onFocusChange: (focus: ForecastFocus) => void
  isUpdating: boolean
  latePay: number | null
  onCountPay: () => void
  onAddAmounts: () => void
}

/** The answer first, then one balance over the days ahead beside where all five end up. */
export function ForecastOutlookPanel({
  forecast, currency, masked, focus, onFocusChange, isUpdating, latePay, onCountPay, onAddAmounts,
}: ForecastOutlookPanelProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const { cycles, incomeKnown, everydaySpendingIncluded } = forecast.forecast
  const verdict = useMemo(() => readForecast(cycles), [cycles])
  const outlook = useMemo(() => buildForecastOutlook(cycles, focus), [cycles, focus])
  if (!outlook || !verdict) return null

  const end = outlook.points[outlook.points.length - 1]
  const active = activeIndex === null || masked ? null : outlook.points[activeIndex] ?? null
  const shown = active ?? { ...end, balance: outlook.closing }
  const target = focus === 'Stability' && forecast.stabilityTarget > 0 ? forecast.stabilityTarget : null
  const money = (value: number) => formatCurrencyVal(value, currency)
  const summary = masked
    ? 'Forecast amounts are hidden.'
    : `${focus} goes from ${money(outlook.opening)} today to ${money(outlook.closing)} on ${formatForecastDate(end.date)}. Its lowest is ${money(outlook.lowest.balance)} on ${formatForecastDate(outlook.lowest.date)}.`

  return (
    <Panel as="section" aria-label="Outlook" className="@container min-w-0 space-y-4">
      {masked ? <h2 className="text-section text-foreground">Outlook</h2> : <ForecastHeadline verdict={verdict} today={forecast.today} currency={currency} />}
      <ForecastGaps incomeKnown={incomeKnown} everydaySpendingIncluded={everydaySpendingIncluded} latePay={latePay} currency={currency}
        onAddAmounts={masked ? undefined : onAddAmounts} onCountPay={onCountPay} />

      <div className="grid min-w-0 gap-4 border-t border-border/60 pt-4 @min-[40rem]:grid-cols-[minmax(0,1fr)_17rem] @min-[40rem]:gap-6">
        <div className="min-w-0">
          {/* The figure doubles as the chart's readout, so scrubbing never covers the line. */}
          <p className="text-label text-muted-foreground">
            {focus} on {formatForecastDate(shown.date)}
            <span role="status">{isUpdating ? ' · Updating…' : ''}</span>
          </p>
          <AmountText value={shown.balance} currency={currency} isMasked={masked} className="text-title text-foreground" />
          <p className="mb-4 min-h-4 truncate text-caption text-muted-foreground">
            {!masked && (active
              ? active.changes.join(', ') || 'No change that day'
              : <>Lowest <AmountText value={outlook.lowest.balance} currency={currency} /> {outlook.lowest.date === forecast.today ? 'today' : `on ${formatForecastDate(outlook.lowest.date)}`}</>)}
          </p>
          <ForecastOutlookChart outlook={outlook} cycles={cycles} color={focusColor(focus)} target={target} summary={summary} currency={currency}
            masked={masked} activeIndex={masked ? null : activeIndex} onActiveIndexChange={setActiveIndex} />
        </div>
        <ForecastBalanceList forecast={forecast} currency={currency} masked={masked} focus={focus}
          onFocusChange={value => { onFocusChange(value); setActiveIndex(null) }} />
      </div>
    </Panel>
  )
}
