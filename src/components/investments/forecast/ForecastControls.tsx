import { FORECAST_MAX_YEARS, FORECAST_MIN_YEARS } from '../../../lib/investmentForecast'
import { FormField } from '../../ui/FormField'
import { PillSwitch } from '../../ui/PillSwitch'
import { RangeInput } from '../../ui/RangeInput'

/** The two questions that shape the forecast, plus how to read the amounts. */
export function ForecastControls({
  years,
  onYearsChange,
  monthlyContribution,
  onMonthlyContributionChange,
  contributionMax,
  contributionStep,
  todayMoney,
  onTodayMoneyChange,
  inflationPercent,
  onInflationPercentChange,
  masked,
  money,
}: {
  years: number
  onYearsChange: (value: number) => void
  monthlyContribution: number
  onMonthlyContributionChange: (value: number) => void
  contributionMax: number
  contributionStep: number
  todayMoney: boolean
  onTodayMoneyChange: (value: boolean) => void
  inflationPercent: number
  onInflationPercentChange: (value: number) => void
  masked: boolean
  money: (value: number) => string
}) {
  return (
    <div className="space-y-5 rounded-control inset-group p-4">
      <FormField
        label={<span className="flex justify-between gap-3"><span>Years ahead</span><strong className="text-foreground">{years} years</strong></span>}
      >
        <RangeInput aria-label="Forecast years" min={FORECAST_MIN_YEARS} max={FORECAST_MAX_YEARS} step={1} value={years} disabled={masked} onChange={event => onYearsChange(Number(event.target.value))} />
      </FormField>
      <FormField
        label={<span className="flex justify-between gap-3"><span>Monthly contribution</span><strong className="text-foreground">{money(monthlyContribution)}</strong></span>}
        hint={`${money(monthlyContribution * 12)} a year`}
      >
        <RangeInput
          aria-label="Hypothetical monthly contribution"
          min={0}
          max={contributionMax}
          step="any"
          value={masked ? 0 : Math.min(monthlyContribution, contributionMax)}
          disabled={masked}
          onChange={event => onMonthlyContributionChange(Math.round(Number(event.target.value) / contributionStep) * contributionStep)}
        />
      </FormField>
      {years > 30 && (
        <p className="text-caption leading-relaxed text-muted-foreground">Years 31–50 use a less certain part of the model.</p>
      )}

      <div className="space-y-3 border-t border-foreground/10 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-caption font-semibold text-foreground">Show in today’s money</p>
          </div>
          <PillSwitch checked={todayMoney} onChange={onTodayMoneyChange} ariaLabel="Show in today’s money" disabled={masked} />
        </div>
        {/* The inflation slider only means anything to the today's-money view, so it
            appears with it instead of sitting on screen unexplained. */}
        {todayMoney && (
          <FormField
            label={<span className="flex justify-between gap-3"><span>Prices rise by</span><strong className="text-foreground">{inflationPercent.toFixed(1)}% a year</strong></span>}
          >
            <RangeInput aria-label="Forecast inflation estimate" min={0} max={10} step={0.1} value={inflationPercent} disabled={masked} onChange={event => onInflationPercentChange(Number(event.target.value))} />
          </FormField>
        )}
      </div>
    </div>
  )
}
