import { useEffect, useRef, useState } from 'react'
import type { LedgerAccount, RecurringPayment, SavingsGoal, SavingsGoalFundingBucket, Transaction, TransactionCategory } from '../../../types'
import type { LedgerAccountInput } from '../../../app/financialData/accountActions'
import type { LedgerAccountReconcileInput } from '../../../lib/api/accounts'
import { formatCurrencyVal } from '../../../lib/utils'
import { bucketEarmarked, getBucketAvailability, getCommittedBreakdown } from '../../../lib/freeRewards'
import { roundMoney } from '../../../lib/money'
import { useAppUi } from '../../../contexts/AppContext'
import { CustomConfirmModal } from '../../ui/CustomConfirmModal'
import { Input } from '../../ui/Input'
import { SensitiveAmount } from '../../ui/SensitiveAmount'
import { buildSingleAccountCorrection } from '../../../lib/accountBalanceCorrection'
import { describeCardBalance, isCreditCardKind } from '../../../lib/creditCards'
import { AccountFormSheet, type AccountFormSaveInput } from './AccountFormSheet'
import { BucketAccountGroup } from './BucketAccountGroup'
import { BucketAccountSetupSheet } from './BucketAccountSetupSheet'
import { ClearCardBalanceSheet } from './ClearCardBalanceSheet'
import { AccountsTotalCard } from './AccountsTotalCard'
import { useInvestmentMarketValue } from './view/useInvestmentMarketValue'
import { useHighlightedElement } from '../../ui/useHighlightedElement'
import {
  hasBucketAccountSetupChanged,
  type BucketSetupPrefill,
  type BucketSetupSessionSnapshot,
} from './view/useBucketAccountSetupView'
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
  onReconcileAccounts: (input: LedgerAccountReconcileInput) => Promise<void> | void
  onNavigateToRecurring?: (recurringId: string) => void
  /** The user's categories; a card rebate is filed under one of them. */
  categories?: TransactionCategory[]
  /** Queues a card payment and, when the bank took some off, its rebate. */
  onSettleCard?: (transactions: Array<Omit<Transaction, 'id'>>) => void
}

interface PendingBalanceCorrection {
  correction: LedgerAccountReconcileInput
  account: LedgerAccount
  targetBalance: number
  bucketTotal: number
}

function SignedAmount({ value, currency, hideSensitive }: { value: number; currency: string; hideSensitive: boolean }) {
  if (Math.abs(value) < 0.005) return <span className="text-muted-foreground">No change</span>
  return (
    <span className={value > 0 ? 'text-accent-ink font-semibold' : 'text-destructive font-semibold'}>
      {value > 0 ? '+' : '−'}
      <SensitiveAmount
        value={Math.abs(value)}
        isMasked={hideSensitive}
        formatFn={amount => formatCurrencyVal(amount, currency)}
        className="font-semibold"
      />
    </span>
  )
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
  useEffect(() => {
    if (highlightedAccountId) setSearchQuery('')
  }, [highlightedAccountId])
  useHighlightedElement(highlightTargetId, onClearHighlightedAccount)

  const [editingAccount, setEditingAccount] = useState<LedgerAccount | null>(null)
  const { showToast } = useAppUi()
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingSplit, setEditingSplit] = useState(false)
  const [editingAvailability, setEditingAvailability] = useState<ReturnType<typeof getBucketAvailability>>()
  const [editingBreakdown, setEditingBreakdown] = useState<{ goals: number; bills: number }>()
  // Rewards always splits held money from free money, since rewards are claimed from what is free.
  // Any other bucket splits once a commitment holds part of it: commitments can be funded from all
  // four buckets, and a balance correction must not spend what they hold.
  const splitsCommitted = (bucket: SavingsGoalFundingBucket) =>
    bucket === 'Rewards' || bucketEarmarked(savingsGoals, bucket) > 0
  const availabilityFor = (bucket: SavingsGoalFundingBucket) => {
    const group = bucketGroups.find(item => item.bucket === bucket)
    return group && bucketPending
      ? getBucketAvailability(group.balance, savingsGoals, bucketPending[bucket], bucket)
      : undefined
  }
  const [formDefaultBucket, setFormDefaultBucket] = useState<LedgerAccount['bucket']>('Essentials')
  const [setupBucket, setSetupBucket] = useState<LedgerAccount['bucket'] | null>(null)
  const [setupPrefill, setSetupPrefill] = useState<BucketSetupPrefill | null>(null)
  const [pendingBalanceCorrection, setPendingBalanceCorrection] = useState<PendingBalanceCorrection | null>(null)
  const [isApplyingCorrection, setIsApplyingCorrection] = useState(false)
  const [clearingCardId, setClearingCardId] = useState<string | null>(null)
  useEffect(() => {
    if (hideSensitive || disabled) setClearingCardId(null)
    if (hideSensitive) {
      setIsFormOpen(false)
      setEditingAccount(null)
      setSetupBucket(null)
      setPendingBalanceCorrection(null)
    }
  }, [hideSensitive, disabled])
  // Read from the live list so the sheet shows the balance as it is now, not when it was opened.
  const clearingCard = clearingCardId ? accounts.find(account => account.id === clearingCardId) ?? null : null

  const editSessionSnapshotRef = useRef<BucketSetupSessionSnapshot | null>(null)

  const openAdd = (bucket: LedgerAccount['bucket'] = 'Essentials') => {
    if (disabled || hideSensitive) return
    setEditingAccount(null)
    setEditingSplit(false)
    setEditingAvailability(undefined)
    setEditingBreakdown(undefined)
    setFormDefaultBucket(bucket)
    setIsFormOpen(true)
  }

  const openEdit = (account: LedgerAccount) => {
    if (disabled || hideSensitive) return
    const group = bucketGroups.find(g => g.bucket === account.bucket)
    editSessionSnapshotRef.current = {
      bucketTotal: roundMoney(group?.balance ?? 0),
      accounts: (group?.allBucketAccounts ?? []).map(item => ({
        id: item.id,
        name: item.name,
        kind: item.kind,
        isArchived: item.isArchived,
        remaining: roundMoney(item.remaining),
      })),
    }
    setEditingAccount(account)
    const split = splitsCommitted(account.bucket)
    const breakdown = split && bucketPending
      ? getCommittedBreakdown(savingsGoals, bucketPending[account.bucket], account.bucket)
      : undefined
    setEditingSplit(split)
    setEditingAvailability(split ? availabilityFor(account.bucket) : undefined)
    setEditingBreakdown(breakdown ? { goals: breakdown.goals, bills: breakdown.bills } : undefined)
    setFormDefaultBucket(account.bucket)
    setIsFormOpen(true)
  }

  const openSetup = (bucket: LedgerAccount['bucket'], prefill: BucketSetupPrefill | null = null) => {
    if (disabled || hideSensitive) return
    setSetupBucket(bucket)
    setSetupPrefill(prefill)
  }

  const openClearCard = (card: LedgerAccount) => {
    if (disabled || hideSensitive) return
    setClearingCardId(card.id)
  }

  const closeForm = () => {
    setIsFormOpen(false)
    setEditingAccount(null)
    setEditingSplit(false)
    setEditingAvailability(undefined)
    setEditingBreakdown(undefined)
    editSessionSnapshotRef.current = null
  }

  const handleFormSave = async (input: AccountFormSaveInput) => {
    if (editingAccount) {
      if (input.targetBalance !== undefined && Math.abs(input.targetBalance - editingAccount.remaining) >= 0.005) {
        const group = bucketGroups.find(g => g.bucket === editingAccount.bucket)
        const currentBucketTotal = group?.balance ?? 0
        const currentBucketAccounts = group?.allBucketAccounts ?? []

        const hasExternalChanges = hasBucketAccountSetupChanged(
          editSessionSnapshotRef.current,
          currentBucketTotal,
          currentBucketAccounts,
        )
        if (hasExternalChanges || (input.expectedCommitted !== undefined &&
          input.expectedCommitted !== availabilityFor(editingAccount.bucket)?.committed)) {
          showToast('The bucket balance or reserved money changed. Close and reopen the editor before saving.', 'Account changed', 'warning')
          return false as const
        }

        const correction = buildSingleAccountCorrection({
          account: editingAccount,
          bucketAccounts: currentBucketAccounts,
          nextBalance: input.targetBalance,
          nextName: input.name,
          nextKind: input.kind,
          nextCreditLimit: input.creditLimit,
          isArchived: input.isArchived,
        })

        if (correction) {
          // Reconciliation carries no statement day. Save it on its own first, with the account
          // otherwise as the correction expects to find it, so the correction's preview stays valid.
          if (editingAccount.kind === 'CreditCard'
            && input.statementDay !== undefined
            && (editingAccount.statementDay ?? null) !== input.statementDay) {
            await onUpdateAccount(editingAccount.id, {
              name: editingAccount.name,
              bucket: editingAccount.bucket,
              kind: editingAccount.kind,
              isArchived: editingAccount.isArchived,
              statementDay: input.statementDay,
            })
          }
          setPendingBalanceCorrection({
            correction: { ...correction, expectedCommitted: input.expectedCommitted },
            account: editingAccount,
            targetBalance: input.targetBalance,
            bucketTotal: currentBucketTotal,
          })
          return
        }
      }

      await onUpdateAccount(editingAccount.id, input)
      return
    }

    const openingAmount = Number(input.openingAmount ?? 0)
    if (Number.isFinite(openingAmount) && Math.abs(openingAmount) >= 0.005) {
      openSetup(input.bucket, {
        name: input.name,
        kind: input.kind,
        target: openingAmount,
        ...(input.creditLimit !== undefined ? { creditLimit: input.creditLimit } : {}),
      })
      closeForm()
      return
    }
    await onAddAccount({ ...input, openingAmount: 0 })
  }

  const handleConfirmBalanceCorrection = async () => {
    if (!pendingBalanceCorrection) return
    const { bucket } = pendingBalanceCorrection.account
    const expectedCommitted = pendingBalanceCorrection.correction.expectedCommitted
    if (expectedCommitted !== undefined && expectedCommitted !== availabilityFor(bucket)?.committed) {
      showToast(`The amount committed in ${bucket} changed. Reopen the editor to review the new split.`, 'Account changed', 'warning')
      setPendingBalanceCorrection(null)
      return
    }
    setIsApplyingCorrection(true)
    try {
      await onReconcileAccounts(pendingBalanceCorrection.correction)
      setPendingBalanceCorrection(null)
      closeForm()
    } finally {
      setIsApplyingCorrection(false)
    }
  }

  const bucketTotals = bucketGroups.map(group => ({
    bucket: group.bucket,
    total: group.allBucketAccounts.filter(account => !account.isArchived).reduce((sum, account) => sum + account.remaining, 0),
  }))
  const netTotal = bucketTotals.reduce((sum, item) => sum + item.total, 0)
  // Today's prices belong only beside today's balances, never a past cycle's closing ones.
  const investmentValue = useInvestmentMarketValue(currency, openAccountCount > 0)

  const activeGroup = editingAccount
    ? bucketGroups.find(g => g.bucket === editingAccount.bucket)
    : bucketGroups.find(g => g.bucket === formDefaultBucket)

  const correctionNewTotal = pendingBalanceCorrection
    ? roundMoney(pendingBalanceCorrection.bucketTotal + pendingBalanceCorrection.targetBalance - pendingBalanceCorrection.account.remaining)
    : 0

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

        {/* Search filter input */}
        {rows.length > 0 && (
          <div className="max-w-sm">
            <Input
              className="rounded-full px-4"
              type="search"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              placeholder="Filter accounts by name or type…"
              aria-label="Filter accounts"
              autoComplete="off"
            />
          </div>
        )}

        {/* 4 BucketAccountGroup cards */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
              onAdd={openAdd}
              onEdit={openEdit}
              onDelete={onRequestDeleteAccount}
              onMoveMoney={openSetup}
              onNavigateToRecurring={onNavigateToRecurring}
              onClearCard={onSettleCard ? openClearCard : undefined}
              searchQuery={searchQuery}
              investmentValue={group.bucket === 'Growth' ? investmentValue : null}
              availability={splitsCommitted(group.bucket) ? availabilityFor(group.bucket) : undefined}
            />
          ))}
        </div>

      </section>

      {/* Account form sheet */}
      <AccountFormSheet
        isOpen={isFormOpen && !pendingBalanceCorrection && !hideSensitive}
        account={editingAccount}
        existingAccounts={accounts}
        bucketAccounts={activeGroup?.allBucketAccounts}
        bucketTotal={activeGroup?.balance}
        splitsCommitted={editingSplit}
        availability={editingAvailability}
        breakdown={editingBreakdown}
        defaultBucket={formDefaultBucket}
        currency={currency}
        onClose={closeForm}
        onSave={handleFormSave}
      />

      {/* Setup / Update balances sheet */}
      <BucketAccountSetupSheet
        isOpen={setupBucket !== null && !hideSensitive}
        bucket={setupBucket}
        // Reconciliation must include every account in the bucket; the search result is only for
        // display and must never turn a filtered edit into a partial bucket snapshot.
        accounts={bucketGroups.find(group => group.bucket === setupBucket)?.allBucketAccounts ?? []}
        bucketTotal={bucketGroups.find(group => group.bucket === setupBucket)?.balance ?? 0}
        committed={setupBucket && splitsCommitted(setupBucket) ? availabilityFor(setupBucket)?.committed : undefined}
        currency={currency}
        hideSensitive={hideSensitive}
        disabled={disabled}
        initialDraft={setupPrefill}
        onClose={() => {
          setSetupBucket(null)
          setSetupPrefill(null)
        }}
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
          onClose={() => setClearingCardId(null)}
          onConfirm={onSettleCard}
        />
      )}

      {/* Single-account balance correction confirmation modal */}
      <CustomConfirmModal
        isOpen={Boolean(pendingBalanceCorrection) && !hideSensitive}
        title="Confirm balance correction"
        confirmText="Apply balance correction"
        cancelText="Go back"
        variant="primary"
        message={pendingBalanceCorrection && (
          <div className="space-y-3">
            <p>
              {isCreditCardKind(pendingBalanceCorrection.correction.targets.find(target => target.id === pendingBalanceCorrection.account.id)?.kind)
                ? <>The card balance on <span className="font-semibold text-foreground">{pendingBalanceCorrection.account.name}</span> will be corrected from <span className="font-semibold text-foreground">{describeCardBalance(pendingBalanceCorrection.account.remaining, value => formatCurrencyVal(value, currency))}</span> to <span className="font-semibold text-foreground">{describeCardBalance(pendingBalanceCorrection.targetBalance, value => formatCurrencyVal(value, currency))}</span>.</>
                : <>The balance for <span className="font-semibold text-foreground">{pendingBalanceCorrection.account.name}</span> will be corrected from <span className="font-semibold text-foreground">{formatCurrencyVal(pendingBalanceCorrection.account.remaining, currency)}</span> to <span className="font-semibold text-foreground">{formatCurrencyVal(pendingBalanceCorrection.targetBalance, currency)}</span>.</>}
            </p>
            <div className="space-y-1.5 rounded-control inset-group p-3 text-label">
              <div className="flex items-center justify-between gap-3">
                <span>Current {pendingBalanceCorrection.account.bucket} total</span>
                <span className="font-semibold text-foreground">{formatCurrencyVal(pendingBalanceCorrection.bucketTotal, currency)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>New {pendingBalanceCorrection.account.bucket} total</span>
                <span className="font-semibold text-foreground">
                  {formatCurrencyVal(correctionNewTotal, currency)}
                </span>
              </div>
              {pendingBalanceCorrection.correction.expectedCommitted !== undefined && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span>Committed (fixed)</span>
                    <span className="font-semibold text-foreground">{formatCurrencyVal(pendingBalanceCorrection.correction.expectedCommitted, currency)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span>New free to spend</span>
                    <span className="font-semibold text-foreground">
                      {formatCurrencyVal(roundMoney(pendingBalanceCorrection.bucketTotal + pendingBalanceCorrection.targetBalance
                        - pendingBalanceCorrection.account.remaining - pendingBalanceCorrection.correction.expectedCommitted), currency)}
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between gap-3 border-t border-foreground/10 pt-1.5">
                <span>Adjustment</span>
                <SignedAmount
                  value={pendingBalanceCorrection.targetBalance - pendingBalanceCorrection.account.remaining}
                  currency={currency}
                  hideSensitive={hideSensitive}
                />
              </div>
            </div>
          </div>
        )}
        onCancel={() => setPendingBalanceCorrection(null)}
        onConfirm={() => { void handleConfirmBalanceCorrection() }}
        isConfirming={isApplyingCorrection}
        confirmingText="Applying..."
      />
    </>
  )
}
