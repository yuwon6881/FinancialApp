import { useState } from 'react'
import { roundMoney } from '../../../lib/money'
import { MAX_NAME_LENGTH } from '../../../lib/nameLimits'
import { formatCurrencyVal } from '../../../lib/utils'
import type { LedgerAccount, LedgerAccountKind } from '../../../types'
import { BeforeAfter } from '../../ui/BeforeAfter'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'
import { focusFirstInvalidField } from '../../ui/formValidation'
import { Input } from '../../ui/Input'
import { ModalActions } from '../../ui/ModalActions'
import { PillSwitch } from '../../ui/PillSwitch'
import { SmartAmountInput } from '../../ui/SmartAmountInput'
import { accountBucketOptionsFor, accountKindOptionsFor } from './accountOptions'
import { BalanceChangeText } from './BalanceChangeText'
import { BucketHoldPreview } from './BucketHoldPreview'
import { useAccountForm, type AccountFormSaveInput, type UseAccountFormOptions } from './view/useAccountForm'

interface AccountFormSheetProps extends Omit<UseAccountFormOptions, 'defaultBucket' | 'defaultKind'> {
  defaultBucket?: LedgerAccount['bucket']
  defaultKind?: LedgerAccountKind
  onClose: () => void
  /** False keeps the sheet open with everything typed, because the change could not be queued. */
  onSave: (input: AccountFormSaveInput) => Promise<void | boolean> | void | boolean
}

const ordinal = (day: number) => {
  const tens = day % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th'
  return `${day}${suffix}`
}

// 0 stands for "not recorded" so the select keeps one value type.
const STATEMENT_DAY_OPTIONS = [
  { value: 0, label: 'Not set' },
  ...Array.from({ length: 31 }, (_, index) => ({ value: index + 1, label: `${ordinal(index + 1)} of the month` })),
]

export function AccountFormSheet({ defaultBucket = 'Essentials', defaultKind = 'Bank', onClose, onSave, ...options }: AccountFormSheetProps) {
  const { isOpen, account, currency } = options
  const form = useAccountForm({ ...options, defaultBucket, defaultKind })
  const [isSaving, setIsSaving] = useState(false)
  const isEditing = account !== null

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const input = form.validate()
    if (!input) {
      focusFirstInvalidField(element)
      return
    }
    setIsSaving(true)
    try {
      if (await onSave(input) !== false) onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const balance = <BalanceSection form={form} account={account} currency={currency} />

  return (
    <BottomSheet
      isOpen={isOpen}
      title={isEditing ? 'Edit account' : 'Add account'}
      onClose={onClose}
      maxWidthClassName="max-w-xl"
      footer={(
        <ModalActions>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>Cancel</Button>
          <Button type="submit" form="ledger-account-form" disabled={isSaving}>
            {isSaving ? 'Saving…' : isEditing ? 'Save changes' : 'Add account'}
          </Button>
        </ModalActions>
      )}
    >
      <form id="ledger-account-form" noValidate onSubmit={submit} className="space-y-5">
        {/* The balance is what an account is opened to change, so it leads; a new one is named first. */}
        {isEditing && balance}

        <div className="space-y-4">
          <FormField label="Account name" required error={form.errors.name}>
            <Input value={form.name} onChange={event => form.setName(event.target.value)} maxLength={MAX_NAME_LENGTH} autoComplete="off" placeholder="Name this account" />
          </FormField>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label="Bucket"
              required
              hint={isEditing && form.isBalanceDirty
                ? 'Save the new balance first, then move the account.'
                : form.isCard ? 'Credit cards sit in Essentials or Rewards.' : undefined}
            >
              <CustomSelect
                value={form.bucket}
                onChange={form.setBucket}
                options={accountBucketOptionsFor(form.kind)}
                ariaLabel="Account bucket"
                disabled={isEditing && form.isBalanceDirty}
                className="w-full"
              />
            </FormField>
            <FormField label="Account type" required error={form.errors.kind}>
              <CustomSelect value={form.kind} onChange={form.changeKind} options={accountKindOptionsFor(form.bucket)} ariaLabel="Account type" className="w-full" />
            </FormField>
          </div>

          {!isEditing && balance}

          {form.isCard && (
            <>
              <FormField
                label={`Credit limit (${currency})`}
                error={form.errors.creditLimit}
                hint="Optional. Shows how much room is left on the card. It is never counted as money you have."
              >
                <SmartAmountInput value={form.creditLimit} onChange={event => form.setCreditLimit(event.target.value)} placeholder="No limit recorded" />
              </FormField>
              <FormField
                label="Statement closes on"
                hint="Optional. The day your bank closes each statement, so you can pay just the statement balance. In a shorter month it closes on the last day."
              >
                <CustomSelect value={form.statementDay} onChange={form.setStatementDay} options={STATEMENT_DAY_OPTIONS} ariaLabel="Day the statement closes" className="w-full" />
              </FormField>
            </>
          )}
        </div>

        {isEditing && (
          <div className="flex items-center gap-4 border-t border-border pt-4">
            <div className="min-w-0 flex-1">
              <p className="text-body font-medium text-foreground">{form.isArchived ? 'Account closed' : 'Close account'}</p>
              <p className="text-caption text-muted-foreground">
                {form.archiveBlocker ?? (form.isArchived
                  ? 'Hidden from new entries. Switch off to reopen.'
                  : 'Hides it from new entries. History stays.')}
              </p>
            </div>
            <PillSwitch
              checked={form.isArchived}
              onChange={form.setIsArchived}
              disabled={form.archiveBlocker !== undefined}
              ariaLabel="Mark account as closed"
            />
          </div>
        )}
      </form>
    </BottomSheet>
  )
}

/** The balance field and, once it matters, what the new balance does to the bucket it sits in. */
function BalanceSection({ form, account, currency }: {
  form: ReturnType<typeof useAccountForm>
  account: LedgerAccount | null
  currency: string
}) {
  const { bucket, change, info, isBalanceDirty, isCard } = form
  const money = (value: number) => formatCurrencyVal(value, currency)
  const hint = account && !form.canEditBalance
    ? account.isArchived ? 'Reopen this account to correct its balance.'
      : form.isArchived ? 'Keep this account open to correct its balance.'
        : `Save the move out of ${account.bucket} first, then correct the balance.`
    : account && isBalanceDirty ? <BalanceChangeText kind={account.kind} current={form.recorded} change={change} money={money} />
      : account ? `Type what ${isCard ? 'your card' : 'your account'} shows today if it is different.`
        : isCard ? 'What you owe on this card now. Leave it blank if it is paid off. Paying it later moves money and is not new spending.'
          : undefined
  const isEditable = form.canEditBalance && info !== undefined
  const hold = isEditable && info.hold && info.hold.committed > 0 ? info.hold : undefined

  return (
    <div className="space-y-3">
      <FormField
        label={`${isCard ? 'Owed today' : 'Balance today'} (${currency})`}
        // Said under the bucket figures instead, beside the money it is about.
        error={form.floorError && hold ? undefined : form.errors.balance}
        hint={hint}
      >
        <SmartAmountInput
          value={form.balanceField}
          onChange={event => form.changeBalance(event.target.value)}
          onFocus={event => event.currentTarget.select()}
          placeholder="0.00"
          autoComplete="off"
          disabled={!form.canEditBalance}
          aria-invalid={form.floorError ? true : undefined}
        />
      </FormField>
      {isEditable && (isBalanceDirty || hold) && (
        <div className="space-y-3 rounded-control inset-group p-3.5" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-label">
            <span className="text-muted-foreground">{bucket} total</span>
            <BeforeAfter before={money(info.total)} after={money(roundMoney(info.total + change))} changed={isBalanceDirty} />
          </div>
          {hold && (
            <BucketHoldPreview bucket={bucket} before={info.total} after={roundMoney(info.total + change)} hold={hold} currency={currency} error={form.floorError} />
          )}
        </div>
      )}
    </div>
  )
}
