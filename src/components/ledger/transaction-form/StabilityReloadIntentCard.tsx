import React, { useState } from 'react'
import { InfoHint } from '../../ui/InfoHint'
import { Button } from '../../ui/Button'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'
import { getMonthCycleLabel, getMonthLabel } from '../../../lib/monthCycleLabel'
import { cycleKeyForDate, DEFAULT_STABILITY_REPAYMENT_CYCLES } from '../../../lib/stabilityRecoveryConstants'
import { stabilityRepaymentPresets, stabilityRepaymentTermOptions } from '../../../lib/stabilityRepaymentTerms'
import { formatCurrencyVal } from '../../../lib/utils'
import type { StabilityReloadIntent } from '../../../types'

export interface StabilityReloadIntentCardProps {
  /** yyyy-MM-dd of the drawdown; repayment opens the cycle after it. */
  date: string
  amount: string | number
  intent: StabilityReloadIntent
  repaymentCycles: number | null | undefined
  error?: string
  cycleDay: number
  currency: string
  hideSensitive: boolean
  onIntentChange: (intent: StabilityReloadIntent) => void
  onRepaymentCyclesChange: (cycles: number) => void
}

/** "Sep 2026 cycle" for one payment, otherwise "Sep – Nov 2026 · 3 payments". Repayment opens the cycle after the spending. */
function repaymentWindowLabel(origin: string, cycles: number): string | undefined {
  if (cycles === 1) return getMonthCycleLabel(origin, 1)
  const start = getMonthLabel(origin, 1)
  const finish = getMonthLabel(origin, cycles)
  if (!start || !finish) return undefined
  const [startMonth, startYear] = start.split(' ')
  const range = startYear === finish.split(' ')[1] ? startMonth + ' – ' + finish : start + ' – ' + finish
  return range + ' · ' + cycles + ' payments'
}

export const StabilityReloadIntentCard: React.FC<StabilityReloadIntentCardProps> = ({
  date,
  amount,
  intent,
  repaymentCycles: chosenCycles,
  error,
  cycleDay,
  currency,
  hideSensitive,
  onIntentChange,
  onRepaymentCyclesChange,
}) => {
  const repaymentCycles = chosenCycles ?? DEFAULT_STABILITY_REPAYMENT_CYCLES
  const [choosingOther, setChoosingOther] = useState(false)
  const isCustomTerm = choosingOther || !stabilityRepaymentPresets.some(option => option.value === repaymentCycles)
  const origin = cycleKeyForDate(date, cycleDay)
  const schedule = origin ? repaymentWindowLabel(origin, repaymentCycles) : undefined
  const cents = Math.round(Math.abs(Number(amount)) * 100)
  // Each cycle asks this share, rounded up to the cent, so the last payment can be a little smaller.
  const share = !hideSensitive && cents > 0
    ? formatCurrencyVal(Math.ceil(cents / repaymentCycles) / 100, currency)
    : null
  const shareSuffix = repaymentCycles === 1 ? 'in one payment' : 'per cycle'
  const isApproximate = repaymentCycles > 1 && cents % repaymentCycles !== 0

  return (
    <div className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 sm:col-span-2">
      <p id="stability-reload-intent-label" className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
        Money out of your Stability fund
        <InfoHint
          label="Stability fund putting-back choice"
          text="Choose I'll put this back to add it to your Stability fund IOU, paid back by a fixed amount each cycle from next cycle. Everything going into the fund counts, including your salary share. If the fund reaches its target first, the rest is cleared. Choose spent for good if you won't put it back."
        />
      </p>
      <div
        className="grid gap-2 sm:grid-cols-2"
        role="radiogroup"
        aria-labelledby="stability-reload-intent-label"
        aria-describedby={error ? 'stability-reload-intent-error' : undefined}
      >
        {([
          ['Required', "I'll put this back"],
          ['NotRequired', "This one's spent for good"],
        ] as const).map(([value, label]) => {
          const selected = intent === value
          return (
            <Button
              key={value}
              variant="tertiary"
              role="radio"
              aria-checked={selected}
              onClick={() => onIntentChange(value)}
              className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2.5 justify-start text-left text-xs font-semibold transition ${
                selected
                  ? 'border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-border/60 bg-card/60 text-foreground hover:bg-muted/40'
              }`}
            >
              <span
                aria-hidden="true"
                className={`flex size-4 shrink-0 items-center justify-center rounded-full border ${
                  selected ? 'border-amber-500' : 'border-border'
                }`}
              >
                {selected && <span className="size-2 rounded-full bg-amber-500" />}
              </span>
              {label}
            </Button>
          )
        })}
      </div>
      {intent === 'Required' && (
        <div className="space-y-2 border-t border-border pt-3">
          <FormField label="Repayment term">
            <CustomSelect
              value={isCustomTerm ? 'other' : repaymentCycles}
              onChange={value => {
                setChoosingOther(value === 'other')
                if (value !== 'other') onRepaymentCyclesChange(value)
              }}
              options={stabilityRepaymentPresets}
              className="w-full"
            />
          </FormField>
          {isCustomTerm && (
            <FormField label="Custom repayment term">
              <CustomSelect
                value={repaymentCycles}
                onChange={value => onRepaymentCyclesChange(value)}
                options={stabilityRepaymentTermOptions()}
                className="w-full"
              />
            </FormField>
          )}
          <div
            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg bg-card/60 px-3 py-2.5"
            aria-live="polite"
            data-testid="stability-repayment-summary"
          >
            {share && (
              <p className="text-sm font-semibold tabular-nums text-foreground">
                {isApproximate ? 'About ' : ''}{share}
                <span className="font-normal text-muted-foreground"> {shareSuffix}</span>
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {schedule ?? 'Starts next financial cycle'}
            </p>
          </div>
        </div>
      )}
      {error && (
        <p id="stability-reload-intent-error" role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
