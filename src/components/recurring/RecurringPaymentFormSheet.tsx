import { Input } from '../ui/Input'
import React from 'react'
import { Edit, Plus } from 'lucide-react'
import type { LedgerAccount, RecurringFrequency, RecurringPayment, TransactionCategory } from '../../types'
// A bill's budget category is written to the ledger, so it obeys the same rule as the
// transaction form's select: money-out categories only, and never an app-owned name.
import { isSelectableTransactionCategory } from '../../lib/categoryFlow'
import { RECURRING_PAYMENT_MODE_LABELS } from '../../lib/recurringPayments'
import { dateLeftOnOldDay } from '../../lib/billReschedule'
import { formatDateForApi } from '../../lib/cycle'
import { isCalendarDate } from '../../lib/financialDate'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { formatBillDate } from './formatters'
import { MAX_NAME_LENGTH } from '../../lib/nameLimits'
import { getCurrencySymbol } from '../../lib/utils'
import { CustomSelect } from '../ui/CustomSelect'
import { DatePicker } from '../ui/DatePicker'
import { BottomSheet } from '../ui/BottomSheet'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import type { RecurringLedgerCategory, RecurringPaymentModeSelection } from './useRecurringPaymentsView'
import { FormField } from '../ui/FormField'
import { Button } from '../ui/Button'
import { ModalActions } from '../ui/ModalActions'

interface RecurringPaymentFormSheetProps {
  isOpen: boolean
  editingPayment: RecurringPayment | null
  errors: Record<string, string>
  name: string
  amountMode: NonNullable<RecurringPayment['amountMode']>
  onAmountModeChange: (value: NonNullable<RecurringPayment['amountMode']>) => void
  amount: string
  category: string
  ledgerCategory: RecurringLedgerCategory
  accountId: string
  accounts: LedgerAccount[]
  frequency: RecurringFrequency
  startDateInput: string
  endDateInput: string
  paymentMode: RecurringPaymentModeSelection
  categories: TransactionCategory[]
  currency: string
  mutationBlocked?: boolean
  securityPending?: boolean
  firstInputRef: React.RefObject<HTMLInputElement | null>
  onNameChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  onAmountChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  onCategoryChange: (value: string) => void
  onLedgerCategoryChange: (value: RecurringLedgerCategory) => void
  onAccountIdChange: (value: string) => void
  onFrequencyChange: (value: RecurringFrequency) => void
  onStartDateChange: (value: string) => void
  onEndDateChange: (value: string) => void
  onPaymentModeChange: (value: RecurringPaymentModeSelection) => void
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}

// Add / Edit bill Modal (bottom sheet on mobile)
export const RecurringPaymentFormSheet: React.FC<RecurringPaymentFormSheetProps> = ({
  isOpen,
  editingPayment,
  errors,
  name,
  amountMode, onAmountModeChange,
  amount,
  category,
  ledgerCategory,
  accountId,
  accounts,
  frequency,
  startDateInput,
  endDateInput,
  paymentMode,
  categories,
  currency,
  mutationBlocked = false,
  securityPending = false,
  firstInputRef,
  onNameChange,
  onAmountChange,
  onCategoryChange,
  onLedgerCategoryChange,
  onAccountIdChange,
  onFrequencyChange,
  onStartDateChange,
  onEndDateChange,
  onPaymentModeChange,
  onSubmit,
  onCancel,
}) => {
  const today = formatDateForApi(useFinancialToday())
  if (!isOpen) return null

  const stillDue = editingPayment && isCalendarDate(startDateInput) ? dateLeftOnOldDay(editingPayment, {
    frequency, dueDate: Number(startDateInput.slice(8)), startDate: startDateInput, endDate: endDateInput || undefined,
  }, today) : null

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onCancel}
      maxWidthClassName="max-w-xl"
      title={
        <span className="flex items-center gap-2">
          {editingPayment ? <Edit className="size-4 text-accent-ink" /> : <Plus className="size-4 text-accent-ink" />}
          {editingPayment ? 'Edit bill' : 'Add a bill'}
        </span>
      }
    >
      <form noValidate onSubmit={onSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {securityPending && mutationBlocked && (
          <p className="sm:col-span-2 rounded-control inset-group px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground" role="status">
            Finishing security check… You can fill this form in, but saving is temporarily disabled.
          </p>
        )}
        {editingPayment && (
          <p className="sm:col-span-2 rounded-xl border border-primary/15 bg-primary/5 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
            Changes start with the next bill. One that is already due or paid stays as it is.
          </p>
        )}
        <FormField label="Bill name" required error={errors.name}>
          <Input
            ref={firstInputRef}
            type="text"
            maxLength={MAX_NAME_LENGTH}
            value={name}
            onChange={onNameChange}
          />
        </FormField>

        {!editingPayment?.linkedLoanId && <FormField label="Bill amount">
          <CustomSelect ariaLabel="Bill amount" value={amountMode} onChange={onAmountModeChange}
            options={[
              { value: 'Fixed', label: 'Fixed amount' },
              { value: 'Manual', label: 'Variable · My estimate' },
              { value: 'Last', label: 'Variable · Last paid bill' },
              { value: 'Average', label: 'Variable · Average of last 3 paid bills' },
            ]} />
          {amountMode !== 'Fixed' && <p className="text-xs text-muted-foreground">
            Confirm the actual amount when paying. {amountMode !== 'Manual' && 'Until you have paid bills, your estimate is used. Then it updates from available bills.'}
          </p>}
        </FormField>}
        <FormField label={`${amountMode === 'Fixed' ? 'Billing amount' : 'Estimated amount'} (${getCurrencySymbol(currency)})`} required error={errors.amount}>
          <SmartAmountInput
            leadingAdornment={(
              <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 select-none text-xs font-semibold text-muted-foreground">
                {getCurrencySymbol(currency)}
              </span>
            )}
            type="text"
            placeholder="0.00"
            value={amount}
            onChange={onAmountChange}
            className={`w-full pr-3.5 ${
              getCurrencySymbol(currency).length > 2 ? 'pl-12' : getCurrencySymbol(currency).length > 1 ? 'pl-10' : 'pl-8'
            }`}
          />
        </FormField>

        <FormField label="Budget category" error={errors.category}>
          <CustomSelect
            ariaLabel="Budget category"
            value={category || (categories.find(c => isSelectableTransactionCategory(c, 'outflow'))?.name || '')}
            onChange={val => onCategoryChange(val)}
            invalid={Boolean(errors.category)}
            options={categories
              .filter(c => isSelectableTransactionCategory(c, 'outflow'))
              .map(c => ({ value: c.name, label: c.name }))}
            className="w-full"
          />
        </FormField>

        <FormField label="Bucket">
          <CustomSelect
            ariaLabel="Bucket"
            value={ledgerCategory}
            onChange={val => onLedgerCategoryChange(val)}
            options={[
              { value: 'Essentials', label: 'Essentials' },
              { value: 'Growth', label: 'Growth' },
              { value: 'Stability', label: 'Stability' },
              { value: 'Rewards', label: 'Rewards' }
            ]}
            className="w-full"
          />
        </FormField>

        <FormField label="Paid from account" required error={errors.accountId}>
          <CustomSelect
            ariaLabel="Paid from account"
            value={accountId}
            onChange={onAccountIdChange}
            invalid={Boolean(errors.accountId)}
            options={[
              { value: '', label: 'Choose an account', disabled: true },
              ...accounts
                .filter(account => account.bucket === ledgerCategory && !account.isArchived)
                .map(account => ({ value: account.id, label: `${account.name} · ${account.bucket}` })),
            ]}
            className="w-full"
          />
        </FormField>

        <FormField
          label="How it's paid"
          required
          error={errors.paymentMode}
        >
          <CustomSelect
            ariaLabel="How it's paid"
            value={paymentMode}
            onChange={onPaymentModeChange}
            invalid={Boolean(errors.paymentMode)}
            options={[
              // The empty option is what gives the untouched trigger its prompt; CustomSelect
              // refuses to select a disabled option, so it can never be submitted.
              { value: '', label: 'Choose how it’s paid', disabled: true },
              { value: 'AutoDeduct', label: RECURRING_PAYMENT_MODE_LABELS.AutoDeduct },
              { value: 'Manual', label: RECURRING_PAYMENT_MODE_LABELS.Manual }
            ]}
            className="w-full"
          />
        </FormField>

        <FormField
          label="Recurring start date"
          required
          error={errors.startDate}
          hint={stillDue ? `Still due ${formatBillDate(stillDue)}. The new day starts after that.` : undefined}
        >
          <DatePicker
            value={startDateInput}
            onChange={onStartDateChange}
            className="w-full"
          />
        </FormField>

        <FormField
          label={editingPayment?.linkedLoanId ? 'End billing date' : 'End billing date (optional)'}
          error={errors.endDate}
          hint={editingPayment?.linkedLoanId
            ? `Changing this updates the payment count for ${editingPayment.linkedLoanName || 'the linked loan'}.`
            : undefined}
        >
          <DatePicker
            value={endDateInput}
            onChange={onEndDateChange}
            clearable
            clearAriaLabel="Clear end billing date"
            placeholder="No end date"
            className="w-full"
          />
        </FormField>

        <FormField label="Payment frequency" className="sm:col-span-2">
          <CustomSelect
            ariaLabel="Payment frequency"
            value={frequency}
            onChange={onFrequencyChange}
            options={[
              { value: 'Monthly', label: 'Monthly' },
              { value: 'Annually', label: 'Annually' }
            ]}
            className="w-full"
          />
        </FormField>

        <ModalActions className="sm:col-span-2 border-t border-border pt-4 mt-1">
          <Button
            variant="secondary"
            type="button"
            onClick={onCancel}
            className="rounded-xl px-4 py-2.5"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={mutationBlocked}
            title={securityPending && mutationBlocked ? 'Finishing security check…' : mutationBlocked ? 'Reveal sensitive data before saving' : undefined}
            
          >
            {editingPayment ? 'Save Changes' : 'Add bill'}
          </Button>
        </ModalActions>
      </form>
    </BottomSheet>
  )
}
