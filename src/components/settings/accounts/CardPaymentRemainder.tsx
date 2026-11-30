import type { TransactionCategory } from '../../../types'
import type { CardRemainder } from '../../../lib/creditCards'
import { Button } from '../../ui/Button'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'

const REMAINDER_OPTIONS: ReadonlyArray<{ value: CardRemainder; label: string; detail: string }> = [
  { value: 'rebate', label: 'The bank took it off', detail: 'Record the difference as a rebate or cashback.' },
  { value: 'owed', label: 'I still owe it', detail: 'A part payment. The rest stays on the card.' },
]

interface CardPaymentRemainderProps {
  amount: string
  bucket: string
  remainder: CardRemainder | null
  rebateCategory: string
  rebateCategories: TransactionCategory[]
  remainderError?: string
  categoryError?: string
  onRemainderChange: (value: CardRemainder) => void
  onRebateCategoryChange: (value: string) => void
}

export function CardPaymentRemainder({
  amount, bucket, remainder, rebateCategory, rebateCategories, remainderError, categoryError,
  onRemainderChange, onRebateCategoryChange,
}: CardPaymentRemainderProps) {
  return (
    <div className="space-y-2 rounded-control inset-group p-3">
      <p id="card-remainder-label" className="text-sm font-semibold text-foreground">
        What about the other {amount}?
      </p>
      <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-labelledby="card-remainder-label">
        {REMAINDER_OPTIONS.map(option => {
          const selected = remainder === option.value
          return (
            <Button
              key={option.value}
              variant="tertiary"
              role="radio"
              aria-checked={selected}
              onClick={() => onRemainderChange(option.value)}
              className={`flex h-auto w-full items-start justify-start gap-2 rounded-lg border px-3 py-2.5 text-left transition ${
                selected
                  ? 'border-primary/60 bg-primary/10 hover:bg-primary/10'
                  : 'border-border/60 bg-card/60 hover:bg-muted/40'
              }`}
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border ${selected ? 'border-primary' : 'border-border'}`}
              >
                {selected && <span className="size-2 rounded-full bg-primary" />}
              </span>
              <span className="min-w-0 space-y-0.5">
                <span className="block text-xs font-semibold text-foreground">{option.label}</span>
                <span className="block whitespace-normal text-xs font-normal text-muted-foreground">{option.detail}</span>
              </span>
            </Button>
          )
        })}
      </div>
      {remainderError && <p role="alert" className="text-xs text-destructive">{remainderError}</p>}

      {remainder === 'rebate' && (
        <FormField
          label="Record the rebate as"
          required
          error={categoryError}
          hint={rebateCategories.length === 0
            ? 'Add an inflow category in Categories & Limits first.'
            : `Adds ${amount} back to ${bucket} and shows in your reports.`}
        >
          <CustomSelect
            value={rebateCategory}
            onChange={onRebateCategoryChange}
            options={rebateCategories.map(category => ({ value: category.name, label: category.name }))}
            placeholder="Choose a category"
            ariaLabel="Rebate category"
            className="w-full"
          />
        </FormField>
      )}
    </div>
  )
}
