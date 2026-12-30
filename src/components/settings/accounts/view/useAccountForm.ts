import { useEffect, useRef, useState } from 'react'
import type { LedgerAccountInput } from '../../../../app/financialData/accountActions'
import { balanceInputValue, bucketFloorError, readBalanceInput, BALANCE_EPSILON, type BucketHold } from '../../../../lib/balanceUpdate'
import { cardOwed, isCreditCardKind } from '../../../../lib/creditCards'
import { roundMoney } from '../../../../lib/money'
import { typedAmount } from '../../../../lib/math'
import { withNewestCopy } from '../../../../lib/newestCopy'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../../../lib/moneyLimits'
import { formatCurrencyVal, maskCurrencyInput } from '../../../../lib/utils'
import type { LedgerAccount, LedgerAccountKind } from '../../../../types'

export interface AccountFormSaveInput extends LedgerAccountInput {
  /** Set only when the balance was changed. */
  targetBalance?: number
}

export interface AccountFormBucket {
  total: number
  hold?: BucketHold
}

export interface UseAccountFormOptions {
  isOpen: boolean
  /** The live account being edited, or null when adding one. */
  account: LedgerAccount | null
  /** Every account in any bucket, closed ones included: the server holds names unique across them all. */
  existingAccounts?: readonly LedgerAccount[]
  /** Each bucket's total and what is held in it, for the effect of a balance; absent before set-up. */
  bucketInfo?: (bucket: LedgerAccount['bucket']) => AccountFormBucket | undefined
  defaultBucket: LedgerAccount['bucket']
  defaultKind: LedgerAccountKind
  currency: string
}

export type AccountFormErrors = Partial<Record<'name' | 'kind' | 'balance' | 'creditLimit', string>>

/** The account sheet's fields and rules. A balance is always the account's own, as the bank shows it. */
export function useAccountForm({
  isOpen, account, existingAccounts, bucketInfo, defaultBucket, defaultKind, currency,
}: UseAccountFormOptions) {
  const [name, setName] = useState('')
  const [bucket, setBucket] = useState<LedgerAccount['bucket']>(defaultBucket)
  const [kind, setKind] = useState<LedgerAccountKind>(defaultKind)
  /** Null while the balance is untouched, so it follows the live account. */
  const [typedBalance, setTypedBalance] = useState<string | null>(null)
  const [creditLimit, setCreditLimit] = useState('')
  const [statementDay, setStatementDay] = useState(0)
  const [isArchived, setIsArchived] = useState(false)
  const [errors, setErrors] = useState<AccountFormErrors>({})
  const sessionRef = useRef<string | null>(null)
  /** The account the fields were filled from, to tell what was changed here. */
  const openedRef = useRef<LedgerAccount | null>(null)

  // Filled once per opening. A sync that hands over a fresh copy of the account must not wipe edits.
  useEffect(() => {
    if (!isOpen) {
      sessionRef.current = null
      return
    }
    const session = account ? `edit:${account.id}` : `create:${defaultBucket}:${defaultKind}`
    if (sessionRef.current === session) return
    sessionRef.current = session
    openedRef.current = account
    setName(account?.name ?? '')
    setBucket(account?.bucket ?? defaultBucket)
    setKind(account?.kind ?? defaultKind)
    setTypedBalance(null)
    setCreditLimit(typeof account?.creditLimit === 'number' ? account.creditLimit.toFixed(2) : '')
    setStatementDay(account?.statementDay ?? 0)
    setIsArchived(account?.isArchived ?? false)
    setErrors({})
  }, [account, defaultBucket, defaultKind, isOpen])

  const isCard = isCreditCardKind(kind)
  const recorded = account ? roundMoney(account.remaining) : 0
  const balanceField = typedBalance ?? (account ? balanceInputValue(recorded, kind) : '')
  const typedValue = readBalanceInput(balanceField, kind)
  // Blank means "not changed" on an account that has a balance, and "nothing yet" on a new one.
  const balance = typedValue ?? recorded
  const isReadable = Number.isFinite(balance)
  const change = isReadable ? roundMoney(balance - recorded) : 0
  const isBalanceDirty = Math.abs(change) >= BALANCE_EPSILON
  const keepsRecorded = account !== null && !isBalanceDirty
  // A correction is recorded against the bucket and state the account has now.
  const canEditBalance = !account || (!account.isArchived && !isArchived && bucket === account.bucket)

  const info = bucketInfo?.(bucket)
  const isCardOwing = account !== null && isCreditCardKind(account.kind) && account.remaining < 0
  const kindError = isCardOwing && !isCard ? 'Pay off what is owed on this card before changing its account type.' : undefined
  const balanceProblem = !canEditBalance || kindError ? undefined
    : !isReadable ? 'Enter a valid balance.'
      : Math.abs(balance) > MAX_MONEY_AMOUNT ? `${isCard ? 'Amount owed' : 'Account balance'} cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
        : balance < 0 && !isCard && !keepsRecorded ? 'Account balance cannot be negative.'
          : balance > 0 && isCard && !account ? 'Amount owed cannot be negative.'
            : undefined
  const floorError = info && canEditBalance && !balanceProblem && isBalanceDirty
    ? bucketFloorError({ bucket, before: info.total, after: roundMoney(info.total + change), hold: info.hold, money: value => formatCurrencyVal(value, currency) })
    : undefined

  const archiveBlocker = isBalanceDirty ? 'Save the new balance first.'
    : isCard && account && !account.isArchived && cardOwed(account) > 0 ? 'Pay off this card before closing it.'
      : account && !account.isArchived && !isCreditCardKind(account.kind) && account.remaining <= -BALANCE_EPSILON
        ? 'Bring this account back to zero before closing it.'
        : undefined

  const changeBalance = (raw: string) => {
    setErrors(({ balance: _balance, ...rest }) => rest)
    setTypedBalance(maskCurrencyInput(raw, balanceField))
  }

  const changeKind = (next: LedgerAccountKind) => {
    // Turning a card into another kind, or back, keeps the balance and only re-reads it as owed or held.
    if (typedBalance !== null && isReadable && isCreditCardKind(next) !== isCard) setTypedBalance(balanceInputValue(balance, next))
    setKind(next)
  }

  /** Checks every field and returns what to save, or null with the reason shown on the field at fault. */
  const validate = (): AccountFormSaveInput | null => {
    const trimmedName = name.trim()
    const clash = existingAccounts?.find(candidate =>
      candidate.id !== account?.id && candidate.name.trim().toLowerCase() === trimmedName.toLowerCase())
    const limit = creditLimit.trim() ? typedAmount(creditLimit) : null
    const next: AccountFormErrors = {}
    // Account writes are queued, so the server's verdict on a clash would arrive long after this
    // sheet has closed. Answering it here keeps it on the field that caused it, and works offline.
    if (!trimmedName) next.name = 'Enter an account name.'
    else if (clash) {
      next.name = clash.isArchived
        ? `"${clash.name}" already exists as a closed account. Reopen it instead, or pick another name.`
        : 'An account with this name already exists. Pick another name.'
    }
    if (kindError) next.kind = kindError
    if (balanceProblem ?? floorError) next.balance = balanceProblem ?? floorError
    if (isCard && limit !== null && (!Number.isFinite(limit) || roundMoney(limit) <= 0 || limit > MAX_MONEY_AMOUNT)) {
      next.creditLimit = limit > MAX_MONEY_AMOUNT
        ? `Credit limit cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
        : 'Enter a credit limit above zero, or leave it blank.'
    }
    setErrors(next)
    if (Object.keys(next).length > 0) return null
    const input = {
      name: trimmedName,
      bucket,
      kind,
      isArchived,
      // The server drops both itself when an account stops being a card.
      ...(isCard ? { creditLimit: limit, statementDay: statementDay || null } : {}),
    }
    return {
      // A change made on another device while this sheet was open stays, unless it was changed here.
      ...withNewestCopy(input, openedRef.current, account),
      openingAmount: account ? undefined : balance,
      targetBalance: account && canEditBalance && isBalanceDirty ? balance : undefined,
    }
  }

  return {
    name, setName,
    bucket, setBucket,
    kind, changeKind,
    balanceField, changeBalance, recorded, change,
    creditLimit, setCreditLimit: (raw: string) => setCreditLimit(maskCurrencyInput(raw, creditLimit)),
    statementDay, setStatementDay,
    isArchived, setIsArchived,
    isCard, isBalanceDirty, canEditBalance, archiveBlocker, info,
    // A dip into held money or a negative is worth saying while it is typed; the rest waits for Save.
    errors: { ...errors, kind: kindError, balance: errors.balance ?? (isBalanceDirty ? balanceProblem ?? floorError : undefined) },
    floorError,
    validate,
  }
}
