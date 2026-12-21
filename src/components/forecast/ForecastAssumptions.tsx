import type { CashFlowForecast } from '../../types'
import { FORECAST_INDICATOR_LABELS, type ForecastIndicatorKind } from '../../lib/forecastIndicators'
import { formatForecastDate } from '../../lib/forecastScenario'
import { AmountText } from '../ui/AmountText'
import { FORECAST_INDICATOR_ICONS } from './forecastIndicatorStyles'

const KEY_ORDER: ForecastIndicatorKind[] = ['overdrawn', 'dips', 'target']

function StabilityTargetNote({ forecast, currency }: { forecast: CashFlowForecast; currency: string }) {
  const { stabilityTarget } = forecast
  const { cycles, stabilityTargetReachedOn } = forecast.forecast
  const reachedOn = stabilityTargetReachedOn
  const alreadyThere = cycles.length > 0 && cycles[0].opening.Stability >= stabilityTarget
  return (
    <li>
      Stability’s target is <AmountText value={stabilityTarget} currency={currency} />.{' '}
      {alreadyThere
        ? 'It’s already at or above that today.'
        : reachedOn
          ? `On these assumptions it first reaches that on ${formatForecastDate(reachedOn)}.`
          : 'On these assumptions it doesn’t reach that in this period.'}
    </li>
  )
}

/** What the projection counts, what it leaves out, and what each marker means, stated only as far as it's true. */
export function ForecastAssumptions({ forecast, currency, masked, skippedCount }: {
  forecast: CashFlowForecast
  currency: string
  masked: boolean
  skippedCount: number
}) {
  const { incomeKnown, everydaySpendingIncluded } = forecast.forecast
  return (
    <div className="space-y-4 pb-1">
      <section aria-labelledby="forecast-included-title" className="space-y-2">
        <h3 id="forecast-included-title" className="text-label text-foreground">Counted</h3>
        <ul className="list-disc space-y-2 pl-5 text-body text-muted-foreground">
          <li>Today’s balance in each category is the starting point. This cycle’s pay is already in it.</li>
          <li>
            Unpaid bills and loan instalments due before the end are included. Overdue amounts count today.
            Paused bills are left out{skippedCount > 0 && `, and so are the ${skippedCount} you skipped here`}.
          </li>
          <li>Each loan stops once it’s repaid, and an interest-only loan’s remaining balance is due with its last instalment.</li>
          <li>
            {incomeKnown
              ? 'From next cycle, the income you entered arrives on the first day and follows your allocation settings.'
              : 'No income is counted after this cycle, because none was entered.'}
          </li>
          <li>
            {everydaySpendingIncluded
              ? 'From next cycle, the everyday spending you entered comes out of Essentials once per cycle.'
              : 'No everyday spending is counted after this cycle, because none was entered.'}
          </li>
          <li>Anything you add under Scenario or Adjust counts. It never changes your records.</li>
        </ul>
      </section>
      <section aria-labelledby="forecast-excluded-title" className="space-y-2">
        <h3 id="forecast-excluded-title" className="text-label text-foreground">Not counted</h3>
        <ul className="list-disc space-y-2 pl-5 text-body text-muted-foreground">
          <li>Extra emergency-fund put-backs beyond your usual Stability share, and any one-off spending you haven’t entered.</li>
          <li>Investment gains and losses, interest, and prices. Balances come only from the categories above.</li>
          {forecast.stabilityTarget > 0 && !masked && <StabilityTargetNote forecast={forecast} currency={currency} />}
        </ul>
      </section>
      {!masked && (
        <section aria-labelledby="forecast-markers-title" className="space-y-2">
          <h3 id="forecast-markers-title" className="text-label text-foreground">Markers beside a category</h3>
          <ul className="space-y-1.5 text-body text-muted-foreground">
            {KEY_ORDER.map(kind => {
              const { icon: Icon, tone } = FORECAST_INDICATOR_ICONS[kind]
              return (
                <li key={kind} className="flex items-center gap-2">
                  <Icon className={`size-3.5 shrink-0 ${tone}`} aria-hidden="true" />
                  {FORECAST_INDICATOR_LABELS[kind]}
                  {kind === 'target' && ' (Stability only)'}
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
