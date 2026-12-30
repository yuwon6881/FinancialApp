import { AnimatePresence, m, useReducedMotion } from 'framer-motion'
import { Repeat } from 'lucide-react'
import { Input } from '../ui/Input'
import { PillSwitch } from '../ui/PillSwitch'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { CustomSelect } from '../ui/CustomSelect'
import { DatePicker } from '../ui/DatePicker'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { FormField } from '../ui/FormField'
import { Button } from '../ui/Button'
import { ModalActions } from '../ui/ModalActions'
import { cn } from '../../lib/utils'
import { COMMITMENT_FUNDING_BUCKETS } from '../../lib/ledgerCategories'
import { MAX_NAME_LENGTH } from '../../lib/nameLimits'
import type { SavingsGoalFundingBucket } from '../../types'

interface SavingsGoalFormProps {
  mode: 'add' | 'edit'
  currency: string
  name: string
  target: string
  date: string
  fundingBucket: SavingsGoalFundingBucket
  priority: string
  isRecurring: boolean
  recurrenceMonths: string
  errors: Record<string, string>
  /** Surplus a lowered target would hand back to free bucket money. Stated, never blocking. */
  releasedByLowerTarget: number
  /** Where that surplus goes: the bucket the goal is in now, even when this edit moves it. */
  releasedToBucket?: SavingsGoalFundingBucket
  /** What this target and deadline would ask for each cycle, from the shared pacing math. */
  requiredPerCycle: number
  formatSensitive: (value: number) => ReactNode
  onNameChange: (value: string) => void
  onTargetChange: (event: ChangeEvent<HTMLInputElement>) => void
  onDateChange: (value: string) => void
  onFundingBucketChange: (value: SavingsGoalFundingBucket) => void
  onPriorityChange: (value: string) => void
  onRecurringChange: (value: boolean) => void
  onRecurrenceMonthsChange: (value: string) => void
  onClearError: (field: string) => void
  onCancel: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

const RECURRENCE_PRESETS = [
  { label: 'Monthly', months: '1' },
  { label: 'Quarterly', months: '3' },
  { label: 'Semi-annual', months: '6' },
  { label: 'Annual', months: '12' },
] as const

export function SavingsGoalForm(props: SavingsGoalFormProps) {
  const isAdd = props.mode === 'add'
  const prefersReducedMotion = useReducedMotion()
  const parsedMonths = Number(props.recurrenceMonths)
  // Only an interval the form will accept (1–120 months) is read back as a schedule.
  const repeatSummary = Number.isInteger(parsedMonths) && parsedMonths >= 1 && parsedMonths <= 120
    ? parsedMonths === 1
      ? 'Restarts every month after completion.'
      : `Restarts every ${parsedMonths} months after completion.`
    : 'Advances the deadline and restarts saving once completed.'
  return (
    <form noValidate onSubmit={props.onSubmit} className="space-y-4 text-xs font-semibold">
      <FormField label="What are you saving for?" required error={props.errors.name}>
        <Input
          type="text"
          value={props.name}
          onChange={event => {
            props.onNameChange(event.target.value)
            props.onClearError('name')
          }}
          maxLength={MAX_NAME_LENGTH}
          className="font-medium"
        />
      </FormField>

      <div className="grid grid-cols-2 gap-4">
        <FormField
          label={`Target (${props.currency})`}
          required
          error={props.errors.target}
          hint={!props.errors.target && props.releasedByLowerTarget > 0
            ? <>Saving returns {props.formatSensitive(props.releasedByLowerTarget)} already set aside to your free {props.releasedToBucket ?? props.fundingBucket} money.</>
            : undefined}
        >
          <SmartAmountInput
            type="text"
            inputMode="decimal"
            value={props.target}
            onChange={event => {
              props.onTargetChange(event)
              props.onClearError('target')
            }}
            placeholder={isAdd ? '0.00' : undefined}
            className="font-medium [appearance:textfield]"
          />
        </FormField>
        <FormField label="Priority">
          <CustomSelect
            ariaLabel="Commitment priority"
            value={props.priority}
            onChange={props.onPriorityChange}
            options={['High', 'Medium', 'Low'].map(value => ({ value, label: value }))}
            className="w-full"
          />
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label="Funded from" error={props.errors.fundingBucket}>
          <CustomSelect
            ariaLabel="Commitment funding bucket"
            value={props.fundingBucket}
            invalid={Boolean(props.errors.fundingBucket)}
            onChange={value => {
              props.onFundingBucketChange(value)
              props.onClearError('fundingBucket')
            }}
            options={COMMITMENT_FUNDING_BUCKETS.map(value => ({ value, label: value }))}
            className="w-full"
          />
        </FormField>
        <FormField
          label="Needed by"
          required
          error={props.errors.date}
          hint={!props.errors.date && props.requiredPerCycle > 0
            ? <>Sets aside about {props.formatSensitive(props.requiredPerCycle)} of your {props.fundingBucket} each cycle.</>
            : undefined}
        >
          <DatePicker
            value={props.date}
            onChange={value => {
              props.onDateChange(value)
              props.onClearError('date')
            }}
            className="w-full"
          />
        </FormField>
      </div>

      <div
        className={cn(
          'overflow-hidden rounded-2xl border transition-colors duration-200',
          props.isRecurring
            ? 'border-accent-ink/25 bg-accent/5'
            : 'border-border/60 bg-muted/10',
        )}
      >
        <div className="flex items-center gap-3 p-3.5">
          <div
            className={cn(
              'grid size-9 shrink-0 place-items-center rounded-xl border transition-colors duration-200',
              props.isRecurring
                ? 'border-accent-ink/25 bg-accent/15 text-accent-ink'
                : 'border-border/60 bg-muted/30 text-muted-foreground',
            )}
            aria-hidden="true"
          >
            <Repeat className="size-4" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-body font-semibold text-foreground">
              This repeats
            </p>
            <p className="text-caption font-normal leading-relaxed text-muted-foreground">
              {props.isRecurring
                ? repeatSummary
                : 'Advances the deadline and restarts saving once completed.'}
            </p>
          </div>
          <PillSwitch
            checked={props.isRecurring}
            onChange={props.onRecurringChange}
            ariaLabel="This repeats"
          />
        </div>

        <AnimatePresence initial={false}>
          {props.isRecurring && (
            <m.div
              key="recurrence-panel"
              initial={prefersReducedMotion ? { opacity: 1, height: 'auto' } : { opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="space-y-3 border-t border-border/50 px-3.5 pb-3.5 pt-3">
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Repeat cadence presets">
                  {RECURRENCE_PRESETS.map(preset => {
                    const isSelected = props.recurrenceMonths === preset.months
                    return (
                      <Button
                        key={preset.months}
                        type="button"
                        variant={isSelected ? 'primary' : 'secondary'}
                        size="sm"
                        aria-pressed={isSelected}
                        onClick={() => {
                          props.onRecurrenceMonthsChange(preset.months)
                          props.onClearError('recurrence')
                        }}
                        className="min-h-11 rounded-xl px-2.5 text-caption font-medium lg:min-h-9"
                      >
                        {preset.label}
                      </Button>
                    )
                  })}
                </div>
                <FormField
                  label="Custom interval"
                  error={props.errors.recurrence}
                >
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-label font-medium text-muted-foreground">Every</span>
                    <Input
                      type="number"
                      min={1}
                      max={120}
                      inputMode="numeric"
                      aria-label="Repeat every (months)"
                      value={props.recurrenceMonths}
                      onChange={event => {
                        props.onRecurrenceMonthsChange(event.target.value)
                        props.onClearError('recurrence')
                      }}
                      className="w-24 text-center font-medium tabular-nums [appearance:textfield]"
                    />
                    <span className="shrink-0 text-label font-medium text-muted-foreground">
                      {parsedMonths === 1 ? 'month' : 'months'}
                    </span>
                  </div>
                </FormField>
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>

      <ModalActions className="border-t border-border pt-4 mt-6">
        <Button variant="secondary" type="button" onClick={props.onCancel} className="rounded-xl py-2.5">
          Cancel
        </Button>
        <Button
          type="submit"
        >
          {isAdd ? 'Add Commitment' : 'Save Changes'}
        </Button>
      </ModalActions>
    </form>
  )
}
