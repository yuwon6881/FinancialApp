import { useEffect, useMemo, useState } from 'react'
import { PencilLine, Plus } from 'lucide-react'
import type { LedgerAccount, RecurringPayment, SavingsGoal, SavingsGoalFundingBucket, Transaction, TransactionCategory } from '../../../types'
import type { LedgerAccountInput } from '../../../app/financialData/accountActions'
import type { LedgerAccountReconcileInput } from '../../../lib/api/accounts'
import type { BucketHold } from '../../../lib/balanceUpdate'
import { bucketEarmarked, getBucketTiedMoney, getCommittedBreakdown } from '../../../lib/freeRewards'
import { createFinalId } from '../../../lib/outboxIds'
import { Button } from '../../ui/Button'
import { Input } from '../../ui/Input'
import { buildBucketCorrection, buildSingleAccountCorrection } from '../../../lib/accountBalanceCorrection'
import { AccountFormSheet } from './AccountFormSheet'
import { BucketAccountGroup } from './BucketAccountGroup'
import { ClearCardBalanceSheet } from './ClearCardBalanceSheet'
import { AccountsTotalCard } from './AccountsTotalCard'
import { UpdateBalancesSheet } from './UpdateBalancesSheet'
import type { AccountFormSaveInput } from './view/useAccountForm'
import { useInvestmentMarketValue } from './view/useInvestmentMarketValue'
import { useHighlightedElement } from '../../ui/useHighlightedElement'
import { useAccountsView } from './view/useAccountsView'

interface AccountsSectionProps {
  savingsGoals?: SavingsGoal[]
  /** Each bucket's unsettled bills, or undefined while they are not known for the current cycle. */
  bucketPending?: Record<SavingsGoalFundingBucket, number>
  accounts: LedgerAccount[]
  recurringPayments?: readonly RecurringPayment[]
  currency: string
  /** Day the financial cycle starts; a card paid out of Stability schedules its put-back from it. */
  cycleDay?: number
  hideSensitive: boolean
  activeSyncId?: string | null
  activeSyncIds?: ReadonlyArray<string>
  deletingId?: string | null
  disabled?: boolean
  highlightedAccountId?: string | null
  onClearHighlightedAccount?: () => void
  onAddAccount: (input: LedgerAccountInput) => Promise<void> | void
  onUpdateAccount: (id: string, input: LedgerAccountInput) => Promise<void> | void
  onRequestDeleteAccount: (id: string) => void
  /** Queues a balance correction; false when it could not be, so the sheet keeps what was typed. */
  onReconcileAccounts: (input: LedgerAccountReconcileInput) => boolean | void
  onNavigateToRecurring?: (recurringId: string) => void
  /** The user's categories; a card rebate is filed under one of them. */
  categories?: TransactionCategory[]
  /** Queues a card payment and, when the bank took some off, its rebate. */
  onSettleCard?: (transactions: Array<Omit<Transaction, 'id'>>) => void
  /** What the Stability fund aims to hold, for the effect of paying a card out of it. */
  stabilityTarget?: number
}

export function AccountsSection({
  accounts,
  savingsGoals = [],
  bucketPending,
  recurringPayments,
  currency,
  cycleDay = 1,
  hideSensitive,
  activeSyncId,
  activeSyncIds,
  deletingId,
  disabled = false,
  highlightedAccountId,
  onClearHighlightedAccount,
  onAddAccount,
  onUpdateAccount,
  onRequestDeleteAccount,
  onReconcileAccounts,
  onNavigateToRecurring,
  categories = [],
  onSettleCard,
  stabilityTarget,
}: AccountsSectionProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const {
    rows,
    billRosters,
    bucketGroups,
    openAccountCount,
    archivedAccountCount,
    isSyncing,
    isDeleting,
  } = useAccountsView({
    accounts,
    recurringPayments,
    activeSyncId,
    activeSyncIds,
    deletingId,
    searchQuery,
  })

  const matchingBucket = highlightedAccountId
    ? bucketGroups.find(g => g.bucket.toLowerCase() === highlightedAccountId.toLowerCase())
    : null
  const highlightTargetId = highlightedAccountId
    ? (matchingBucket
        ? `bucket-account-group-${matchingBucket.bucket}`
        : highlightedAccountId === '1'
          ? 'settings-panel-accounts'
          : `account-row-${highlightedAccountId}`)
    : null
  const [openAccountIds, setOpenAccountIds] = useState<ReadonlySet<string>>(new Set())
  const toggleAccount = (id: string) => setOpenAccountIds(current => {
    const next = new Set(current)
    if (!next.delete(id)) next.add(id)
    return next
  })
  // A link to an account (search, a card that needs paying) arrives with that account opened.
  useEffect(() => {
    if (!highlightedAccountId) return
    setSearchQuery('')
    setOpenAccountIds(current => new Set(current).add(highlightedAccountId))
  }, [highlightedAccountId])
  useHighlightedElement(highlightTargetId, onClearHighlightedAccount)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [formDefaultBucket, setFormDefaultBucket] = useState<LedgerAccount['bucket']>('Essentials')
  /** The buckets Update balances covers: all of them, or the one it was opened from. */
  const [balancesScope, setBalancesScope] = useState<LedgerAccount['bucket'] | 'all' | null>(null)
  const [clearingCardId, setClearingCardId] = useState<string | null>(null)
  // Read from the live list, so an open sheet works on balances as they are now, not when it opened.
  const editingAccount = editingId ? accounts.find(account => account.id === editingId) ?? null : null
  const clearingCard = clearingCardId ? accounts.find(account => account.id === clearingCardId) ?? null : null

  useEffect(() => {
    if (hideSensitive || disabled) setClearingCardId(null)
    if (hideSensitive) {
      setIsFormOpen(false)
      setEditingId(null)
      setBalancesScope(null)
    }
  }, [hideSensitive, disabled])

  // Rewards always holds bills aside, since rewards are claimed from what is free. Any other bucket
  // does once a commitment holds part of it: Essentials can fund commitments too, one saved in
  // Stability or Growth before the rule may still hold money, and a balance correction must not
  // spend what they hold.
  const holds = useMemo(() => Object.fromEntries(bucketGroups.map(({ bucket }) => [
    bucket,
    bucketPending && (bucket === 'Rewards' || bucketEarmarked(savingsGoals, bucket) > 0)
      ? getCommittedBreakdown(savingsGoals, bucketPending[bucket], bucket)
      : undefined,
  ])) as Record<SavingsGoalFundingBucket, BucketHold | undefined>, [bucketGroups, bucketPending, savingsGoals])
  const balanceBuckets = useMemo(() => bucketGroups
    .filter(group => balancesScope === null || balancesScope === 'all' || group.bucket === balancesScope)
    // Every account goes along, whatever the page is filtered to: the server checks the whole bucket.
    .map(group => ({ bucket: group.bucket, accounts: group.allBucketAccounts, hold: holds[group.bucket] })),
  [balancesScope, bucketGroups, holds])

  const openAdd = (bucket: LedgerAccount['bucket'] = 'Essentials') => {
    if (disabled || hideSensitive) return
    setEditingId(null)
    setFormDefaultBucket(bucket)
    setIsFormOpen(true)
  }
  const openEdit = (account: LedgerAccount) => {
    if (disabled || hideSensitive) return
    setEditingId(account.id)
    setIsFormOpen(true)
  }
  const openBalances = (scope: LedgerAccount['bucket'] | 'all') => {
    if (disabled || hideSensitive) return
    setBalancesScope(scope)
  }
  const openClearCard = (card: LedgerAccount) => {
    if (disabled || hideSensitive) return
    setClearingCardId(card.id)
  }
  const closeForm = () => {
    setIsFormOpen(false)
    setEditingId(null)
  }

  /** What was held when money is taken out, which the server checks has not moved since. */
  const expectedCommitted = (bucket: LedgerAccount['bucket'], change: number) => change < 0 ? holds[bucket]?.committed : undefined

  const handleFormSave = async ({ targetBalance, ...input }: AccountFormSaveInput) => {
    if (editingAccount) {
      const correction = targetBalance === undefined ? null : buildSingleAccountCorrection({
        account: editingAccount,
        bucketAccounts: bucketGroups.find(group => group.bucket === editingAccount.bucket)?.allBucketAccounts ?? [],
        nextBalance: targetBalance,
        nextName: input.name,
        nextKind: input.kind,
        nextCreditLimit: input.creditLimit,
        isArchived: input.isArchived,
        expectedCommitted: expectedCommitted(editingAccount.bucket, targetBalance - editingAccount.remaining),
      })
      if (!correction) {
        await onUpdateAccount(editingAccount.id, input)
        return
      }
      if (onReconcileAccounts(correction) === false) return false
      // A correction carries no statement day, so a new one follows as its own update.
      if (input.kind === 'CreditCard' && (editingAccount.statementDay ?? null) !== (input.statementDay ?? null)) {
        await onUpdateAccount(editingAccount.id, input)
      }
      return
    }

    const opening = input.openingAmount ?? 0
    if (Math.abs(opening) < 0.005) {
      await onAddAccount({ ...input, openingAmount: 0 })
      return
    }
    // A starting balance changes its bucket, so the account is opened by a correction that says so.
    const id = createFinalId('ledgerAccount')
    const queued = onReconcileAccounts(buildBucketCorrection({
      bucket: input.bucket,
      accounts: bucketGroups.find(group => group.bucket === input.bucket)?.allBucketAccounts ?? [],
      added: { id, name: input.name, kind: input.kind, target: opening, creditLimit: input.creditLimit },
      expectedCommitted: expectedCommitted(input.bucket, opening),
    }))
    if (queued === false) return false
    if (input.statementDay) await onUpdateAccount(id, { ...input, openingAmount: undefined })
    return
  }

  const bucketTotals = bucketGroups.map(group => ({
    bucket: group.bucket,
    total: group.allBucketAccounts.filter(account => !account.isArchived).reduce((sum, account) => sum + account.remaining, 0),
  }))
  const netTotal = bucketTotals.reduce((sum, item) => sum + item.total, 0)
  // Today's prices belong only beside today's balances, never a past cycle's closing ones.
  const investmentValue = useInvestmentMarketValue(currency, openAccountCount > 0)

  return (
    <>
      {/* Wealth › Accounts has no tab row, so this is a named region rather than a tab panel. */}
      <section
        id="settings-panel-accounts"
        aria-labelledby="accounts-region-title"
        className="space-y-6"
      >
        <h3 id="accounts-region-title" className="sr-only">Accounts</h3>
        {/* What all the accounts add up to, card balances already netted off, then how that total
            divides across the four buckets -- the one figure the bucket cards below never state. */}
        {openAccountCount > 0 && (
          <AccountsTotalCard
            bucketTotals={bucketTotals}
            netTotal={netTotal}
            investmentValue={investmentValue}
            openAccountCount={openAccountCount}
            archivedAccountCount={archivedAccountCount}
            currency={currency}
            hideSensitive={hideSensitive}
          />
        )}

        {rows.length > 0 && (
          // One line on a phone, where Add account keeps only its icon; the narrowest give Update balances its own.
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
            <Input
              className="min-w-0 grow-[99] basis-36 rounded-full pl-4 pr-2 sm:max-w-sm sm:pr-4"
              type="search"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              placeholder="Filter accounts"
              aria-label="Filter accounts"
              autoComplete="off"
            />
            <Button variant="secondary" className="max-sm:w-11 max-sm:px-0 sm:ml-auto" onClick={() => openAdd()} disabled={disabled || hideSensitive}>
              <Plus className="size-4" aria-hidden="true" />
              <span className="max-sm:sr-only">Add account</span>
            </Button>
            <Button className="whitespace-nowrap max-sm:grow" onClick={() => openBalances('all')} disabled={disabled || hideSensitive || openAccountCount === 0}>
              <PencilLine className="size-4 max-sm:hidden" aria-hidden="true" />
              Update balances
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
          {bucketGroups.map(group => (
            <BucketAccountGroup
              highlightedAccountId={highlightedAccountId}
              key={group.bucket}
              bucket={group.bucket}
              description={group.description}
              accounts={group.accounts}
              allBucketAccounts={group.allBucketAccounts}
              currency={currency}
              hideSensitive={hideSensitive}
              disabled={disabled || hideSensitive}
              isDeleting={isDeleting}
              isSyncing={isSyncing}
              billRosters={billRosters}
              openAccountIds={openAccountIds}
              onToggleAccount={toggleAccount}
              onAdd={openAdd}
              onEdit={openEdit}
              onDelete={onRequestDeleteAccount}
              onUpdateBalances={openBalances}
              onNavigateToRecurring={onNavigateToRecurring}
              onClearCard={onSettleCard ? openClearCard : undefined}
              searchQuery={searchQuery}
              availability={holds[group.bucket] && bucketPending
                ? getBucketTiedMoney(group.balance, savingsGoals, bucketPending[group.bucket], group.bucket)
                : undefined}
            />
          ))}
        </div>

      </section>

      <AccountFormSheet
        isOpen={isFormOpen && !hideSensitive && (editingId === null || editingAccount !== null)}
        account={editingAccount}
        existingAccounts={accounts}
        bucketInfo={bucket => ({ total: bucketGroups.find(group => group.bucket === bucket)?.balance ?? 0, hold: holds[bucket] })}
        defaultBucket={formDefaultBucket}
        currency={currency}
        onClose={closeForm}
        onSave={handleFormSave}
      />

      <UpdateBalancesSheet
        isOpen={balancesScope !== null && !hideSensitive}
        buckets={balanceBuckets}
        currency={currency}
        onClose={() => setBalancesScope(null)}
        onReconcileAccounts={onReconcileAccounts}
      />

      {/* Pay credit card sheet */}
      {onSettleCard && (
        <ClearCardBalanceSheet
          card={hideSensitive || disabled || clearingCard?.isArchived ? null : clearingCard}
          accounts={accounts}
          categories={categories}
          currency={currency}
          cycleDay={cycleDay}
          bucketContext={{
            categories: bucketGroups.map(group => ({ name: group.bucket, remaining: group.balance })),
            savingsGoals,
            reservedBills: bucketPending,
            targetStabilityFund: stabilityTarget,
          }}
          onClose={() => setClearingCardId(null)}
          onConfirm={onSettleCard}
        />
      )}
    </>
  )
}
