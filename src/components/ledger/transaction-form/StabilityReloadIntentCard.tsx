import { useId } from 'react'
import { Minus, Plus, ShieldCheck } from 'lucide-react'
import { ChoiceCards } from '../../ui/ChoiceCards'
import { IconButton } from '../../ui/IconButton'
import { InfoHint } from '../../ui/InfoHint'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { cycleKeyForDate, DEFAULT_STABILITY_REPAYMENT_CYCLES, MAX_STABILITY_REPAYMENT_CYCLES } from '../../../lib/stabilityRecoveryConstants'
import { clampRepaymentCycles, planStabilityRepayment, repaymentTermLabel, STABILITY_REPAYMENT_PRESETS } from '../../../lib/stabilityRepaymentTerms'
import { formatCurrencyVal } from '../../../lib/utils'
import type { StabilityReloadIntent } from '../../../types'
import { ChipPicker } from './TransactionPickers'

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

const INTENT_CHOICES = [
  { value: 'Required', label: "I'll put this back", detail: 'A set amount each cycle, starting next cycle.' },
  { value: 'NotRequired', label: "This one's spent for good", detail: 'Nothing to pay back later.' },
] as const

/**
 * Asked whenever money leaves the Stability fund: is it borrowed or gone, and if borrowed, over how
 * long. The answer leads with what each cycle will ask for, since that is what the length decides.
 */
export function StabilityReloadIntentCard({
  date, amount, intent, repaymentCycles, error, cycleDay, currency, hideSensitive, onIntentChange, onRepaymentCyclesChange,
}: StabilityReloadIntentCardProps) {
  const id = useId()
  const cycles = repaymentCycles ?? DEFAULT_STABILITY_REPAYMENT_CYCLES
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-control inset-group p-3.5 sm:col-span-2 sm:p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
          <ShieldCheck className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 id={`${id}-title`} className="inline-flex items-center gap-1 text-subsection text-foreground">
            Will you put this back?
            <InfoHint
              label="Stability fund putting-back choice"
              text="Choose I'll put this back to pay it back by a fixed amount each cycle from next cycle. Everything going into the fund counts, including your salary share. If the fund reaches its target first, the rest is cleared. Choose spent for good if you won't put it back."
            />
          </h3>
          <p className="text-caption text-muted-foreground">This money comes out of your Stability fund.</p>
        </div>
      </div>

      <ChoiceCards
        className="mt-3"
        value={intent === 'Unanswered' ? null : intent}
        options={INTENT_CHOICES}
        onChange={onIntentChange}
        labelledBy={`${id}-title`}
        describedBy={error ? `${id}-error` : undefined}
      />

      {intent === 'Required' && (
        <RepaymentTerm
          amount={Number(amount)}
          cycles={cycles}
          originCycle={cycleKeyForDate(date, cycleDay)}
          currency={currency}
          hideSensitive={hideSensitive}
          onChange={next => onRepaymentCyclesChange(clampRepaymentCycles(next))}
        />
      )}
      {error && <p id={`${id}-error`} role="alert" className="mt-2 text-caption text-destructive">{error}</p>}
    </section>
  )
}

function RepaymentTerm({ amount, cycles, originCycle, currency, hideSensitive, onChange }: {
  amount: number
  cycles: number
  originCycle: string | undefined
  currency: string
  hideSensitive: boolean
  onChange: (cycles: number) => void
}) {
  const plan = planStabilityRepayment(amount, cycles, originCycle)
  return (
    <div className="mt-4 space-y-3 border-t border-foreground/10 pt-3.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-label font-medium text-muted-foreground">Put it back over</p>
        <div role="group" aria-label="Number of cycles" className="flex items-center gap-1">
          <IconButton label="One cycle fewer" variant="secondary" disabled={cycles <= 1} onClick={() => onChange(cycles - 1)}><Minus className="size-4" /></IconButton>
          <output className="min-w-19 text-center text-body font-semibold tabular-nums text-foreground">{repaymentTermLabel(cycles)}</output>
          <IconButton label="One cycle more" variant="secondary" disabled={cycles >= MAX_STABILITY_REPAYMENT_CYCLES} onClick={() => onChange(cycles + 1)}><Plus className="size-4" /></IconButton>
        </div>
      </div>
      <ChipPicker
        label="Usual lengths"
        value={String(cycles)}
        options={STABILITY_REPAYMENT_PRESETS.map(preset => ({ value: String(preset), label: String(preset), name: repaymentTermLabel(preset) }))}
        onChange={value => onChange(Number(value))}
        className="grid grid-cols-5 [&>*]:px-0"
      />
      <div aria-live="polite" data-testid="stability-repayment-summary" className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
          {!hideSensitive && plan.share !== null && (
            <p className="text-title tabular-nums text-foreground">
              {plan.isApproximate && <span className="text-body font-normal text-muted-foreground">About </span>}
              {formatCurrencyVal(plan.share, currency)}
              <span className="text-body font-normal text-muted-foreground"> {cycles === 1 ? 'in one payment' : 'per cycle'}</span>
            </p>
          )}
          {cycles > 1 && <p className="text-label text-muted-foreground">{cycles} payments</p>}
        </div>
        {/* One segment for each payment, so a longer plan looks as long as it is. */}
        <div aria-hidden="true" className="flex h-1.5 gap-0.5">
          {Array.from({ length: cycles }, (_, index) => (
            <span key={index} className="min-w-0 flex-1 rounded-full" style={{ backgroundColor: getCategoryChartColor('Stability') }} />
          ))}
        </div>
        <div className="flex justify-between gap-3 text-caption text-muted-foreground">
          {plan.onlyCycle
            ? <span>{plan.onlyCycle}</span>
            : plan.first && plan.last
              ? <><span>First {plan.first}</span><span>Last {plan.last}</span></>
              : <span>Starts next financial cycle</span>}
        </div>
      </div>
    </div>
  )
}
