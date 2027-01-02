import { Button } from '../../ui/Button'
import { FormField } from '../../ui/FormField'
import { InfoHint } from '../../ui/InfoHint'
import { RangeInput } from '../../ui/RangeInput'

/**
 * Aiming for a number is optional, so it is offered rather than assumed: nothing
 * about a target exists — line, odds, or required deposit — until it is asked for.
 */
export function ForecastTargetSection({
  target,
  onAdd,
  onRemove,
  onChange,
  targetMax,
  targetStep,
  targetChance,
  requiredContribution,
  maxMonthlyContribution,
  onUseRequiredAmount,
  isCalculating,
  masked,
  money,
}: {
  target: number | null
  onAdd: () => void
  onRemove: () => void
  onChange: (value: number) => void
  targetMax: number
  targetStep: number
  years: number
  targetChance: number | undefined
  requiredContribution: number | undefined
  maxMonthlyContribution: number
  onUseRequiredAmount: () => void
  isCalculating: boolean
  masked: boolean
  money: (value: number) => string
}) {
  if (target === null) {
    return (
      <div className="mt-5 flex flex-col gap-3 rounded-control inset-group p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-caption font-semibold text-foreground">Want to aim for a number?</p>
        </div>
        <Button variant="primary" size="sm" disabled={masked} onClick={onAdd} className="w-full shrink-0 justify-center sm:w-auto sm:self-auto">Add a target</Button>
      </div>
    )
  }

  const hasRequired = requiredContribution !== undefined && Number.isFinite(requiredContribution)
  const canUseRequired = hasRequired && requiredContribution <= maxMonthlyContribution

  return (
    <div className="mt-5 space-y-4 rounded-control inset-group p-4">
      <FormField
        label={<span className="flex justify-between gap-3"><span>Target amount</span><strong className="text-foreground">{money(target)}</strong></span>}
      >
        <RangeInput
          aria-label="Forecast target amount"
          min={0}
          max={targetMax}
          step={targetMax % targetStep === 0 && target % targetStep === 0 ? targetStep : 'any'}
          value={masked ? 0 : Math.min(target, targetMax)}
          disabled={masked}
          onChange={event => {
            const value = Number(event.target.value)
            onChange(value === targetMax ? targetMax : Math.round(value / targetStep) * targetStep)
          }}
        />
      </FormField>

      <div className="grid gap-3 sm:grid-cols-2">
        <article className="rounded-control bg-muted dark:bg-card p-3">
          <div className="flex items-center gap-1">
            <p className="text-label font-medium text-muted-foreground">Chance of reaching your target</p>
            <InfoHint
              label="the chance of reaching your target"
              text="Share of simulated paths that reach the target with your chosen amount."
            />
          </div>
          <strong className="mt-1 block break-words text-section tabular-nums text-foreground">
            {/* The chance is computed from the hidden portfolio value, so it is masked with it. */}
            {masked ? '••%' : targetChance === undefined ? 'Calculating…' : `${Math.round(targetChance * 100)}%`}
          </strong>
        </article>
        <article className="rounded-control bg-muted dark:bg-card p-3">
          <div className="flex items-center gap-1">
            <p className="text-label font-medium text-muted-foreground">Monthly amount for your target</p>
            <InfoHint
              label="the monthly amount for your target"
              text="Amount for the middle outcome; markets may vary."
            />
          </div>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <strong className="block text-title tabular-nums text-foreground">{isCalculating || !hasRequired ? 'Calculating…' : money(requiredContribution)}</strong>
              <span className="text-caption text-muted-foreground">Middle estimate · {hasRequired ? money(requiredContribution * 12) : '—'} a year</span>
            </div>
            <Button variant="secondary" size="sm" disabled={masked || !canUseRequired} onClick={onUseRequiredAmount} className="w-full justify-center sm:w-auto sm:self-auto">
              {!masked && requiredContribution !== undefined && requiredContribution > maxMonthlyContribution
                ? 'Above slider limit'
                : 'Use this amount'}
            </Button>
          </div>
        </article>
      </div>

      <div className="flex justify-end">
        <Button variant="secondary" size="sm" onClick={onRemove}>Remove target</Button>
      </div>
    </div>
  )
}
