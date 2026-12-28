import type { TransactionCategory } from '../../../types'
import type { CardRemainder } from '../../../lib/creditCards'
import { ChoiceCards } from '../../ui/ChoiceCards'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'

const REMAINDER_OPTIONS: ReadonlyArray<{ value: CardRemainder; label: string; detail: string }> = [
  { value: 'owed', label: 'I still owe it', detail: 'A part payment. The rest stays on the card.' },
  { value: 'rebate', label: 'The bank took it off', detail: 'Record the difference as a rebate or cashback.' },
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
    <div className="space-y-3 rounded-control inset-group p-3.5">
      <p id="card-remainder-label" className="text-subsection text-foreground">
        What about the other {amount}?
      </p>
      <ChoiceCards
        value={remainder}
        options={REMAINDER_OPTIONS}
        onChange={onRemainderChange}
        labelledBy="card-remainder-label"
        describedBy={remainderError ? 'card-remainder-error' : undefined}
      />
      {remainderError && <p id="card-remainder-error" role="alert" className="text-caption text-destructive">{remainderError}</p>}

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
