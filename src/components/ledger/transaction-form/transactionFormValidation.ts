import type { LedgerAccount } from '../../../types'
import { isCalendarDate } from '../../../lib/financialDate'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../../lib/moneyLimits'
import { isStabilityReloadFormDrawdown } from '../../../lib/stabilityRecovery'
import { RELOAD_ANSWER_MISSING } from '../../../lib/stabilityReloadAnswer'
import { typedAmount } from '../../../lib/math'

export function validateTransactionForm(state: {
  description: string
  amount: string
  date: string
  transactionType?: string
  ledgerCategory?: string
  transferSource?: string
  transferTarget?: string
  accountId?: string | null
  counterAccountId?: string | null
  splitAccountIds?: Partial<Record<'Essentials' | 'Growth' | 'Stability' | 'Rewards', string>>
  stabilityReloadIntent?: string
  category?: string
  accounts?: LedgerAccount[]
}) {
  const errors: Record<string, string> = {}
  if (!state.description.trim()) {
    errors.description = 'Description is required.'
  }
  const parsedAmount = typedAmount(state.amount)
  if (!state.amount.trim()) {
    errors.amount = 'Amount is required.'
  } else if (isNaN(parsedAmount) || parsedAmount <= 0) {
    errors.amount = 'Please enter a valid amount greater than 0.'
  } else if (parsedAmount > MAX_MONEY_AMOUNT) {
    errors.amount = `Amount cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
  }
  if (!state.date) {
    errors.date = 'Posting date is required.'
  } else if (!isCalendarDate(state.date.slice(0, 10))) {
    errors.date = 'Choose a date that exists.'
  }
  // A new entry opens with neither picked, so both must be chosen before it saves. `category` is
  // only checked when the caller passes it; a transfer carries neither.
  const explicitAccountMove = state.ledgerCategory === 'AccountMove'
  if (state.transactionType !== 'transfer' && !explicitAccountMove) {
    if (state.category !== undefined && !state.category.trim()) errors.category = 'Choose a category.'
    if (!state.ledgerCategory) {
      errors.ledgerCategory = state.transactionType === 'inflow' ? 'Choose where this money goes.' : 'Choose the bucket this comes from.'
    }
  }
  if (state.transactionType === 'transfer' && !explicitAccountMove) {
    if (!state.transferSource) errors.transferSource = 'Choose the source category.'
    if (!state.transferTarget) errors.transferTarget = 'Choose the target category.'
  }
  if (state.transactionType === 'transfer' || explicitAccountMove) {
    if (!state.accountId) errors.accountId = 'Choose the account sending the money.'
    if (!state.counterAccountId) errors.counterAccountId = 'Choose the account receiving the money.'
  }
  if (state.ledgerCategory && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(state.ledgerCategory)
    && !state.accountId && state.transactionType !== 'transfer') {
    errors.accountId = 'Choose the account that holds this bucket money.'
  }
  if (state.ledgerCategory === 'Income' && state.transactionType !== 'transfer') {
    for (const bucket of ['Essentials', 'Growth', 'Stability', 'Rewards'] as const) {
      const accountId = state.splitAccountIds?.[bucket]
      const account = accountId ? state.accounts?.find(candidate => candidate.id === accountId) : undefined
      if (!accountId) errors[`splitAccountIds.${bucket}`] = `Choose the ${bucket} receiving account.`
      else if (state.accounts && (!account || account.bucket !== bucket || account.isArchived)) {
        errors[`splitAccountIds.${bucket}`] = `Choose an open ${bucket} account.`
      }
    }
  }
  if (explicitAccountMove || (state.transactionType === 'transfer' && state.transferSource && state.transferSource === state.transferTarget)) {
    if (state.accountId && state.accountId === state.counterAccountId) {
      errors.counterAccountId = 'Choose two different accounts.'
    }
    if (state.accounts) {
      const source = state.accounts.find(account => account.id === state.accountId)
      const target = state.accounts.find(account => account.id === state.counterAccountId)
      if (!source || source.isArchived) errors.accountId ??= 'Choose an open source account.'
      if (!target || target.isArchived) errors.counterAccountId ??= 'Choose an open destination account.'
      else if (source && target.bucket !== source.bucket) errors.counterAccountId ??= 'Choose a destination account in the same bucket.'
    }
  }
  if (isStabilityReloadFormDrawdown({
    transactionType: state.transactionType ?? '',
    ledgerCategory: state.ledgerCategory ?? '',
    transferSource: state.transferSource ?? '',
    transferTarget: state.transferTarget ?? '',
  }) && state.stabilityReloadIntent !== 'Required' && state.stabilityReloadIntent !== 'NotRequired') {
    errors.stabilityReloadIntent = RELOAD_ANSWER_MISSING
  }
  return errors
}
