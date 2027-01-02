import type { CashFlowForecast } from '../../types'
import { committedFor } from '../../lib/forecastOutlook'
import { formatForecastDate } from '../../lib/forecastScenario'
import { AmountText } from '../ui/AmountText'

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

/** What the projection counts and what it leaves out, stated only as far as it's true. */
export function ForecastIncluded({ forecast, currency, masked, skippedCount }: {
  forecast: CashFlowForecast
  currency: string
  masked: boolean
  skippedCount: number
}) {
  const { incomeKnown, everydaySpendingIncluded, cycles, stabilityPutBackOn } = forecast.forecast
  const pay = forecast.incomeThisCycle
  const hasCommitments = cycles.some(cycle => committedFor(cycle, 'Total') > 0)
  const owes = (cycles[0]?.stabilityOwed ?? 0) > 0 || Boolean(stabilityPutBackOn)
  return (
    <div className="space-y-4 pb-1">
      <section aria-labelledby="forecast-included-title" className="space-y-2">
        <h3 id="forecast-included-title" className="text-label text-foreground">Counted</h3>
        <ul className="list-disc space-y-2 pl-5 text-body text-muted-foreground">
          <li>
            Today’s balance in each category is the starting point.{' '}
            {pay === 0
              ? 'No pay is recorded this cycle yet, so none is counted until next cycle.'
              : 'Pay recorded this cycle is already in it, and no more is added until next cycle.'}
          </li>
          <li>
            Unpaid bills and loan instalments due before the end are included. Overdue amounts count today.
            Paused bills are left out{skippedCount > 0 && `, and so are the ${skippedCount} you skipped here`}.
          </li>
          <li>An entry you recorded with a later date counts on that day, not in today’s balance.</li>
          <li>Each loan stops once it’s repaid, and an interest-only loan’s remaining balance is due with its last instalment.</li>
          <li>
            {incomeKnown
              ? 'From next cycle, the income you entered arrives on the first day and follows your allocation settings. Pay already recorded for a cycle is part of it.'
              : 'No income is counted after this cycle, because none was entered.'}
          </li>
          <li>
            {everydaySpendingIncluded
              ? 'From next cycle, the everyday spending you entered comes out of Essentials once per cycle.'
              : 'No everyday spending is counted after this cycle, because none was entered.'}
          </li>
          {hasCommitments && (
            <li>Commitments keep their money in the balance. “Not committed” is the rest, if each cycle’s share is set aside on time.</li>
          )}
          {owes && <li>Money going into Stability puts back what you owe it, the salary share included.</li>}
          {forecast.stabilityTarget > 0 && !masked && <StabilityTargetNote forecast={forecast} currency={currency} />}
          <li>Every what-if that is switched on counts. None of them changes your records.</li>
        </ul>
      </section>
      <section aria-labelledby="forecast-excluded-title" className="space-y-2">
        <h3 id="forecast-excluded-title" className="text-label text-foreground">Not counted</h3>
        <ul className="list-disc space-y-2 pl-5 text-body text-muted-foreground">
          <li>Extra Stability fund put-backs beyond your usual salary share, and any one-off spending you haven’t entered.</li>
          <li>Investment gains and losses, interest, and prices. Balances come only from the categories above.</li>
        </ul>
      </section>
    </div>
  )
}
