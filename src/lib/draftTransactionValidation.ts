import type { LedgerAccount, Transaction, TransactionCategory } from '../types'
import { validateTransactionForm } from '../components/ledger/transaction-form/transactionFormValidation'

const parseTransfer = (ledgerCategory: string) => {
  const [source = '', target = ''] = ledgerCategory.slice('Transfer:'.length).split('->').map(value => value.trim())
  return { source, target }
}

/**
 * A draft can wait for days while an account is closed, moved to another bucket or removed. The
 * server would refuse it then, after it had already left the queue, so it is caught here.
 */
function findAccountIssues(draft: Transaction, accounts: readonly LedgerAccount[], errors: Record<string, string>) {
  const check = (field: string, accountId: string | null | undefined, bucket: string) => {
    if (errors[field] || !accountId) return
    const account = accounts.find(candidate => candidate.id === accountId)
    if (!account || account.isPendingDelete) errors[field] = 'The account chosen for this is no longer there. Choose another.'
    else if (account.isArchived) errors[field] = `${account.name} is closed. Choose an open account.`
    else if (bucket && account.bucket.toLowerCase() !== bucket.toLowerCase()) errors[field] = `${account.name} is now in ${account.bucket}. Choose ${bucket === 'Essentials' ? 'an' : 'a'} ${bucket} account.`
  }
  const ledger = draft.ledgerCategory
  if (ledger.startsWith('Transfer:')) {
    const { source, target } = parseTransfer(ledger)
    check('accountId', draft.accountId, source)
    check('counterAccountId', draft.counterAccountId, target)
  } else if (ledger === 'Income' || ledger.startsWith('IncomeSplit:')) {
    for (const [bucket, accountId] of Object.entries(draft.splitAccountIds ?? {})) check(`splitAccountIds.${bucket}`, accountId, bucket)
  } else {
    const isMove = ledger.toLowerCase() === 'accountmove'
    check('accountId', draft.accountId, isMove ? '' : ledger)
    if (isMove) check('counterAccountId', draft.counterAccountId, '')
  }
}

export function getDraftTransactionIssues(
  draft: Transaction,
  categories: TransactionCategory[],
  /** Left out, or empty, while the accounts are still loading: nothing can be said about them then. */
  accounts: readonly LedgerAccount[] = [],
): string[] {
  const isAccountMove = draft.ledgerCategory.toLowerCase() === 'accountmove'
  const isTransfer = draft.ledgerCategory.startsWith('Transfer:') || isAccountMove
  const isIncome = draft.ledgerCategory === 'Income' || draft.ledgerCategory.startsWith('IncomeSplit:')
  const transactionType = isAccountMove ? 'accountMove' : isTransfer ? 'transfer' : draft.amount < 0 ? 'outflow' : 'inflow'
  const transfer = draft.ledgerCategory.startsWith('Transfer:') ? parseTransfer(draft.ledgerCategory) : { source: '', target: '' }
  const errors = validateTransactionForm({
    description: draft.description,
    amount: Math.abs(draft.amount).toFixed(2),
    date: draft.date,
    transactionType,
    ledgerCategory: isAccountMove ? 'AccountMove' : isTransfer ? '' : isIncome ? 'Income' : draft.ledgerCategory,
    transferSource: transfer.source,
    transferTarget: transfer.target,
    accountId: draft.accountId,
    counterAccountId: draft.counterAccountId,
    splitAccountIds: draft.splitAccountIds ?? undefined,
    stabilityReloadIntent: draft.stabilityReloadIntent,
  })

  if (!isTransfer) {
    const category = categories.find(item => item.name.toLowerCase() === draft.category.toLowerCase())
    if (!category || category.isPendingDelete || (category.type && category.type !== 'both' && category.type !== transactionType)) {
      errors.category = 'Choose a category that matches this money direction.'
    }
    const allowedLedgerCategories = transactionType === 'inflow'
      ? ['Income', 'Essentials', 'Growth', 'Stability', 'Rewards']
      : ['Essentials', 'Growth', 'Stability', 'Rewards']
    if (!allowedLedgerCategories.includes(draft.ledgerCategory) && !(transactionType === 'inflow' && isIncome)) {
      errors.ledgerCategory = 'Choose a valid ledger category.'
    }
  }

  if (accounts.length > 0) {
    findAccountIssues(draft, accounts, errors)
    if (isAccountMove && !errors.accountId && !errors.counterAccountId) {
      const bucketOf = (id?: string | null) => accounts.find(account => account.id === id)?.bucket
      if (bucketOf(draft.accountId) !== bucketOf(draft.counterAccountId)) {
        errors.counterAccountId = 'These two accounts are no longer in the same bucket. Choose them again.'
      }
    }
  }

  return [...new Set(Object.values(errors).filter(Boolean))]
}
