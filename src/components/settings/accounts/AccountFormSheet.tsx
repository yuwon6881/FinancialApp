import { useEffect, useRef, useState } from 'react'
import { Archive, CircleHelp } from 'lucide-react'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { PillSwitch } from '../../ui/PillSwitch'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'
import { Input } from '../../ui/Input'
import { ModalActions } from '../../ui/ModalActions'
import { SmartAmountInput } from '../../ui/SmartAmountInput'
import { focusFirstInvalidField } from '../../ui/formValidation'
import type { LedgerAccount, LedgerAccountKind } from '../../../types'
import type { LedgerAccountInput } from '../../../app/financialData/accountActions'
import { getCategoryBadgeClass } from '../../../lib/categoryColors'
import { cardOwed, describeCardBalance, isCreditCardKind } from '../../../lib/creditCards'
import { roundMoney } from '../../../lib/money'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../../lib/moneyLimits'
import { formatCurrencyVal, maskCurrencyInput } from '../../../lib/utils'
import { ACCOUNT_KIND_ICONS, ACCOUNT_KIND_LABELS, accountBucketOptionsFor, accountKindOptionsFor } from './accountOptions'
import { BucketBalanceSplitSection, type CommittedBreakdown } from './BucketBalanceSplitSection'

export interface AccountFormSaveInput extends LedgerAccountInput {
  targetBalance?: number
  expectedCommitted?: number
}
interface AccountFormSheetProps {
  isOpen: boolean
  account: LedgerAccount | null
  /**
   * Every account the user already has, in any bucket and including closed ones. The server holds
   * account names unique per user across the whole ledger, so the name check needs the full list,
   * not `bucketAccounts`.
   */
  existingAccounts?: readonly LedgerAccount[]
  bucketAccounts?: LedgerAccount[]
  bucketTotal?: number
  /**
   * Whether this edit splits the bucket into committed money, which stays put, and free to spend,
   * the figure the user edits. True for Rewards and for any bucket a commitment holds money in.
   */
  splitsCommitted?: boolean
  /** The bucket's committed and free money; undefined while its bills are still loading. */
  availability?: { committed: number; freeToSpend: number }
  breakdown?: CommittedBreakdown
  defaultBucket?: LedgerAccount['bucket']
  defaultKind?: LedgerAccountKind
  currency: string
  onClose: () => void
  onSave: (input: AccountFormSaveInput) => Promise<void | false> | void | false
}

const parseField = (value: string) => value.trim() ? Number(value) : Number.NaN

// A card's balance field reads as what is owed, so the stored balance is its negation. Switching a
// row in or out of the card kind re-expresses the same balance rather than flipping its sign.
const toSigned = (field: number, isCard: boolean) => isCard ? 0 - field : field
const toField = (signed: number, isCard: boolean) => toSigned(signed, isCard).toFixed(2)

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

export function AccountFormSheet({
  isOpen,
  account,
  existingAccounts,
  bucketAccounts,
  bucketTotal,
  splitsCommitted = false,
  availability,
  breakdown,
  defaultBucket = 'Essentials',
  defaultKind = 'Bank',
  currency,
  onClose,
  onSave,
}: AccountFormSheetProps) {
  const [name, setName] = useState('')
  const [bucket, setBucket] = useState<LedgerAccount['bucket']>(defaultBucket)
  const [kind, setKind] = useState<LedgerAccountKind>(defaultKind)
  const [openingAmount, setOpeningAmount] = useState('')
  const [balanceAmount, setBalanceAmount] = useState('')
  const [creditLimitAmount, setCreditLimitAmount] = useState('')
  const [statementDay, setStatementDay] = useState(0)
  const [isArchived, setIsArchived] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openingError, setOpeningError] = useState<string | null>(null)
  const [balanceError, setBalanceError] = useState<string | null>(null)
  const [creditLimitError, setCreditLimitError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  const isEditing = Boolean(account)
  const isSplitEdit = Boolean(account) && splitsCommitted
  const isCard = isCreditCardKind(kind)
  const initializedSessionKeyRef = useRef<string | null>(null)
  const hydratedFreeBalanceRef = useRef(false)

  useEffect(() => {
    if (!isOpen) {
      initializedSessionKeyRef.current = null
      hydratedFreeBalanceRef.current = false
      return
    }
    const sessionKey = account ? `edit:${account.id}` : `create:${defaultBucket}:${defaultKind}`
    if (initializedSessionKeyRef.current === sessionKey) {
      if (isSplitEdit && availability && !hydratedFreeBalanceRef.current) {
        hydratedFreeBalanceRef.current = true
        setBalanceAmount(previous => (previous === '' ? availability.freeToSpend.toFixed(2) : previous))
      }
      return
    }
    initializedSessionKeyRef.current = sessionKey
    hydratedFreeBalanceRef.current = Boolean(isSplitEdit && availability)
    const initialKind = account?.kind ?? defaultKind
    setName(account?.name ?? '')
    setBucket(account?.bucket ?? defaultBucket)
    setKind(initialKind)
    setOpeningAmount('')
    setBalanceAmount(isSplitEdit
      ? availability?.freeToSpend.toFixed(2) ?? ''
      : account ? toField(account.remaining, isCreditCardKind(initialKind)) : '')
    setCreditLimitAmount(typeof account?.creditLimit === 'number' ? account.creditLimit.toFixed(2) : '')
    setStatementDay(account?.statementDay ?? 0)
    setIsArchived(account?.isArchived ?? false)
    setError(null)
    setOpeningError(null)
    setBalanceError(null)
    setCreditLimitError(null)
  }, [account, defaultBucket, defaultKind, isOpen, isSplitEdit, availability])

  const changeKind = (nextKind: LedgerAccountKind) => {
    const wasCard = isCreditCardKind(kind)
    const willBeCard = isCreditCardKind(nextKind)
    if (!isSplitEdit && wasCard !== willBeCard) {
      const balance = parseField(balanceAmount)
      if (Number.isFinite(balance)) setBalanceAmount(toField(toSigned(balance, wasCard), willBeCard))
      const opening = parseField(openingAmount)
      if (Number.isFinite(opening)) setOpeningAmount(toField(toSigned(opening, wasCard), willBeCard))
    }
    setKind(nextKind)
  }

  const effectiveBucketTotal = bucketTotal ?? (
    bucketAccounts
      ? bucketAccounts.reduce((sum, item) => sum + item.remaining, 0)
      : (account ? account.remaining : 0)
  )
  const parsedBalanceField = parseField(balanceAmount)
  const isFreeEdited = isSplitEdit && availability != null &&
    roundMoney(parsedBalanceField) !== availability.freeToSpend
  const parsedBalance = isSplitEdit && account
    ? isFreeEdited && availability
      ? roundMoney(account.remaining + availability.committed + parsedBalanceField - effectiveBucketTotal)
      : account.remaining
    : toSigned(parsedBalanceField, isCard)
  const canEditFreeBalance = isSplitEdit && availability != null &&
    !account?.isArchived && !isArchived && bucket === account?.bucket
  // A card still owing cannot become another kind, in any bucket. In a split edit a typed
  // free-to-spend change is a separate correction, so only an untouched balance is judged here.
  const isCardConversionBlocked = Boolean(
    account && isCreditCardKind(account.kind) && !isCard && account.remaining < 0
      && (!isSplitEdit || !isFreeEdited),
  )
  // The balance the account already has may always be kept while it is renamed or otherwise
  // edited: a non-card a settled bill left below zero, or a card in credit, whose field reads as a
  // negative amount owed. Only a new negative entry, or a card turned into a non-card, is refused.
  const keepsCurrentBalance = Boolean(
    account && isCreditCardKind(account.kind) === isCard
      && Number.isFinite(parsedBalance) && Math.abs(parsedBalance - account.remaining) < 0.005,
  )
  const isBalanceValid = isSplitEdit
    ? Number.isFinite(parsedBalanceField) && parsedBalanceField >= 0 && parsedBalanceField <= MAX_MONEY_AMOUNT
      && (isCard ? parsedBalance >= -MAX_MONEY_AMOUNT : parsedBalance >= 0 || keepsCurrentBalance)
      && parsedBalance <= MAX_MONEY_AMOUNT
    : Number.isFinite(parsedBalanceField) && parsedBalanceField <= MAX_MONEY_AMOUNT
      && (parsedBalanceField >= 0 || keepsCurrentBalance)
  const balanceDiff = isBalanceValid && account ? roundMoney(parsedBalance - account.remaining) : 0
  const isBalanceDirty = isEditing && !account?.isArchived && isBalanceValid && Math.abs(balanceDiff) >= 0.005
  const owesOnCard = Boolean(account && !account.isArchived && cardOwed(account) > 0)
  const isOverdrawnNonCard = Boolean(account && !account.isArchived && !isCreditCardKind(account.kind) && account.remaining <= -0.005)
  const isArchiveBlocked = isBalanceDirty || (isCard && owesOnCard) || isOverdrawnNonCard
  const nextBucketTotal = roundMoney(effectiveBucketTotal + balanceDiff)
  const freeBalanceDisabledHint = account?.isArchived
    ? 'Reopen this account to adjust free-to-spend money.'
    : isArchived
      ? 'Keep this account open to adjust free-to-spend money.'
      : `Keep this account in ${account?.bucket ?? bucket} to adjust free-to-spend money.`

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('Enter an account name.')
      focusFirstInvalidField(form)
      return
    }

    // The server holds names unique per user and answers a clash with a 409. Account writes go
    // through the outbox, so that 409 arrives long after this sheet has closed -- and during the
    // first-run coverage gate there is no toast surface mounted to carry it at all. Answering it
    // here keeps the verdict on the field that caused it, and works offline besides.
    const duplicate = existingAccounts?.find(candidate =>
      candidate.id !== account?.id
      && candidate.name.trim().toLowerCase() === trimmedName.toLowerCase())
    if (duplicate) {
      setError(duplicate.isArchived
        ? `"${duplicate.name}" already exists as a closed account. Reopen it instead, or pick another name.`
        : 'An account with this name already exists. Pick another name.')
      focusFirstInvalidField(form)
      return
    }

    const parsedOpeningField = openingAmount.trim() ? Number(openingAmount) : 0
    if (!isEditing && (!Number.isFinite(parsedOpeningField) || parsedOpeningField < 0 || parsedOpeningField > MAX_MONEY_AMOUNT)) {
      setOpeningError(parsedOpeningField < 0
        ? (isCard ? 'Amount owed cannot be negative.' : 'Starting amount cannot be negative.')
        : parsedOpeningField > MAX_MONEY_AMOUNT
          ? `${isCard ? 'Amount owed' : 'Starting amount'} cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
          : 'Enter a valid starting amount.')
      focusFirstInvalidField(form)
      return
    }

    if (isCardConversionBlocked) {
      setBalanceError('Pay off what is owed on this card before changing its account type.')
      focusFirstInvalidField(form)
      return
    }

    if (isEditing && !account?.isArchived && (!isSplitEdit || canEditFreeBalance) && !isBalanceValid) {
      setBalanceError(parsedBalanceField > MAX_MONEY_AMOUNT || parsedBalance > MAX_MONEY_AMOUNT
        ? `Account balance cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
        : isSplitEdit
          ? Number.isFinite(parsedBalanceField) && parsedBalanceField >= 0
            ? `This account does not hold enough to make that correction. Edit another ${bucket} account or enter a higher amount.`
            : 'Enter a free-to-spend amount of zero or more.'
          : Number.isFinite(parsedBalanceField) ? 'Account balance cannot be negative.' : 'Enter a valid balance.')
      focusFirstInvalidField(form)
      return
    }

    const parsedLimit = creditLimitAmount.trim() ? Number(creditLimitAmount) : null
    if (isCard && parsedLimit !== null && (!Number.isFinite(parsedLimit) || roundMoney(parsedLimit) <= 0 || parsedLimit > MAX_MONEY_AMOUNT)) {
      setCreditLimitError(Number.isFinite(parsedLimit) && parsedLimit > MAX_MONEY_AMOUNT
        ? `Credit limit cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
        : 'Enter a credit limit above zero, or leave it blank.')
      focusFirstInvalidField(form)
      return
    }

    setError(null)
    setOpeningError(null)
    setBalanceError(null)
    setCreditLimitError(null)
    setIsSaving(true)
    try {
      const saved = await onSave({
        name: trimmedName,
        bucket,
        kind,
        openingAmount: isEditing ? undefined : toSigned(parsedOpeningField, isCard),
        targetBalance: isBalanceDirty && (!isSplitEdit || canEditFreeBalance) ? parsedBalance : undefined,
        ...(canEditFreeBalance && isBalanceDirty && availability
          ? { expectedCommitted: availability.committed } : {}),
        isArchived,
        // The server drops the limit itself when an account stops being a card.
        ...(isCard ? { creditLimit: parsedLimit, statementDay: statementDay || null } : {}),
      })
      if (saved !== false) onClose()
    } finally {
      setIsSaving(false)
    }
  }

  const AccountIcon = ACCOUNT_KIND_ICONS[kind] ?? CircleHelp
  const bucketBadgeClass = getCategoryBadgeClass(bucket)
  const balanceLabel = isCard ? `Owed today (${currency})` : `Balance today (${currency})`

  return (
    <BottomSheet
      isOpen={isOpen}
      title={isSplitEdit && account ? `Edit ${account.bucket} account` : isEditing ? 'Edit account' : 'Add account'}
      onClose={onClose}
      maxWidthClassName="max-w-xl"
      footer={(
        <ModalActions>
          <Button variant="secondary" type="button" onClick={onClose} disabled={isSaving} className="rounded-xl">Cancel</Button>
          <Button variant="primary" type="submit" form="ledger-account-form" disabled={isSaving} className="rounded-xl shadow-md">
            {isSaving ? 'Saving…' : isEditing ? 'Save changes' : 'Add account'}
          </Button>
        </ModalActions>
      )}
    >
      <form id="ledger-account-form" noValidate onSubmit={submit} className="space-y-4">
        <div className="flex items-center gap-3 rounded-control inset-group p-3.5">
          <div className={`grid size-10 shrink-0 place-items-center rounded-xl border ${bucketBadgeClass}`} aria-hidden="true">
            <AccountIcon className="size-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-caption font-semibold text-foreground">
                {isSplitEdit && account ? `Update this ${account.bucket} account` : isEditing ? 'Update this account' : 'New account'}
              </p>
              {isEditing && isArchived && (
                <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-label font-medium text-muted-foreground">
                  Closed
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{ACCOUNT_KIND_LABELS[kind]} in {bucket}</p>
            {isSplitEdit && availability && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Committed money stays reserved for commitments and bills. Adjust free to spend to update this account.
              </p>
            )}
            {isCard && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                Purchases count as spending when you make them. Paying the card later is a move between your accounts, not new spending.
              </p>
            )}
          </div>
        </div>

        {isSplitEdit && availability && account && (
          <BucketBalanceSplitSection
            bucket={account.bucket}
            accountName={name}
            accountRemaining={account.remaining}
            isCard={isCard}
            bucketAccountsCount={bucketAccounts?.length ?? 1}
            effectiveBucketTotal={effectiveBucketTotal}
            nextBucketTotal={nextBucketTotal}
            availability={availability}
            breakdown={breakdown}
            balanceAmount={balanceAmount}
            balanceError={balanceError}
            balanceDiff={balanceDiff}
            isBalanceDirty={isBalanceDirty}
            isBalanceValid={isBalanceValid}
            canEdit={canEditFreeBalance}
            disabledHint={freeBalanceDisabledHint}
            currency={currency}
            onBalanceChange={next => {
              setBalanceError(null)
              setBalanceAmount(maskCurrencyInput(next, balanceAmount))
            }}
          />
        )}
        {isSplitEdit && !availability && !account?.isArchived && (
          <div className="rounded-control inset-group p-3.5 text-label text-muted-foreground">
            Open bills are still loading. Reopen this editor once loaded to adjust free-to-spend money.
          </div>
        )}

        {/* Core fields */}
        <div className="space-y-3.5">
          {isSplitEdit && (
            <p className="pt-1 text-label font-medium text-muted-foreground">Account details</p>
          )}
          <FormField label="Account name" required error={error ?? undefined}>
            <Input
              value={name}
              onChange={event => setName(event.target.value)}
              maxLength={200}
              autoComplete="off"
              placeholder="Name this account"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4">
            <FormField
              label="Bucket"
              required
              hint={isBalanceDirty
                ? 'Move this account to another bucket on its own, then correct the balance.'
                : isCard ? 'Credit cards sit in Essentials or Rewards.' : undefined}
            >
              <CustomSelect
                value={bucket}
                onChange={setBucket}
                options={accountBucketOptionsFor(kind)}
                ariaLabel="Account bucket"
                disabled={isBalanceDirty}
                className="w-full"
              />
            </FormField>
            <FormField label="Account type" required>
              <CustomSelect
                value={kind}
                onChange={changeKind}
                options={accountKindOptionsFor(bucket)}
                ariaLabel="Account type"
                className="w-full"
              />
            </FormField>
          </div>


          {/* Balance Field */}
          {!isEditing ? (
            <FormField
              label={balanceLabel}
              error={openingError ?? undefined}
              hint={isCard ? 'What you currently owe on this card. Leave it at 0 if it is paid off.' : undefined}
            >
              <SmartAmountInput
                value={openingAmount}
                onChange={event => setOpeningAmount(maskCurrencyInput(event.target.value, openingAmount))}
                placeholder="0.00"
              />
            </FormField>
          ) : !isSplitEdit ? (
            <div className="space-y-1.5">
              <FormField
                label={balanceLabel}
                error={balanceError ?? undefined}
                hint={account?.isArchived ? 'Reopen this account to correct its balance.' : undefined}
              >
                <SmartAmountInput
                  value={balanceAmount}
                  onChange={event => setBalanceAmount(maskCurrencyInput(event.target.value, balanceAmount))}
                  placeholder="0.00"
                  disabled={account?.isArchived}
                />
              </FormField>
              {account && !account.isArchived && (
                <div className="px-0.5 text-xs">
                  {!isBalanceDirty ? (
                    <span className="text-muted-foreground">{isCard ? 'Amount owed unchanged' : 'Balance unchanged'}</span>
                  ) : (
                    <span className="font-medium text-accent-ink">
                      {isCard
                        ? `Was ${describeCardBalance(account.remaining, value => formatCurrencyVal(value, currency))}`
                        : `Was ${formatCurrencyVal(account.remaining, currency)}`} · {bucket} total becomes {formatCurrencyVal(nextBucketTotal, currency)}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : null}

          {isCard && (
            <FormField
              label={`Credit limit (${currency})`}
              error={creditLimitError ?? undefined}
              hint="Optional. Shows how much room is left on the card. It is never counted as money you have."
            >
              <SmartAmountInput
                value={creditLimitAmount}
                onChange={event => setCreditLimitAmount(maskCurrencyInput(event.target.value, creditLimitAmount))}
                placeholder="No limit recorded"
              />
            </FormField>
          )}

          {isCard && (
            <FormField
              label="Statement closes on"
              hint="Optional. The day your bank closes each statement, so you can pay just the statement balance. In a shorter month it closes on the last day."
            >
              <CustomSelect
                value={statementDay}
                onChange={setStatementDay}
                options={STATEMENT_DAY_OPTIONS}
                ariaLabel="Day the statement closes"
                className="w-full"
              />
            </FormField>
          )}
        </div>

        {/* Options Section: Lifecycle Status */}
        {isEditing && (
          <div className="space-y-3 pt-1">
            {/* Account Status / Archive Card */}
            <div
              className={`flex items-center gap-3 rounded-2xl border p-3.5 transition duration-150 ${
                isArchived ? 'border-transparent inset-group' : 'border-border/60 bg-muted/10'
              } ${isArchiveBlocked ? 'opacity-60' : ''}`}
            >
              <div
                className={`grid size-9 shrink-0 place-items-center rounded-xl border transition duration-150 ${
                  isArchived
                    ? 'border-border bg-muted/60 text-foreground'
                    : 'border-border/60 bg-muted/30 text-muted-foreground'
                }`}
                aria-hidden="true"
              >
                <Archive className="size-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <p id="account-closed-label" className="text-xs font-semibold text-foreground sm:text-sm">
                  {isArchived ? 'Account closed' : 'Close account'}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {isBalanceDirty
                    ? 'Save the balance correction first.'
                    : isCard && owesOnCard
                      ? 'Pay off this card before closing it.'
                      : isOverdrawnNonCard
                        ? 'Bring this account back to zero before closing it.'
                        : isArchived
                        ? 'Hidden from new entries. Switch off to reopen.'
                        : 'Hides it from new entries. History stays.'}
                </p>
              </div>
              <PillSwitch
                checked={isArchived}
                onChange={setIsArchived}
                disabled={isArchiveBlocked}
                ariaLabel="Mark account as closed"
              />
            </div>
          </div>
        )}

      </form>
    </BottomSheet>
  )
}
