import { PencilLine, Plus } from 'lucide-react'
import type { LedgerAccount } from '../../../types'
import type { AccountBillRoster as AccountBillRosterType } from '../../../lib/accountBillRoster'
import { cn, formatCurrencyVal } from '../../../lib/utils'
import { splitBucketCards } from '../../../lib/creditCards'
import type { BucketTiedMoney } from '../../../lib/freeRewards'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { panelClass } from '../../ui/panelStyles'
import { Button } from '../../ui/Button'
import { DataTablePagination } from '../../ui/DataTable'
import { EmptyState } from '../../ui/EmptyState'
import { OverflowMenu } from '../../ui/OverflowMenu'
import { SensitiveAmount } from '../../ui/SensitiveAmount'
import { useClientPagination } from '../../ui/useClientPagination'
import { AccountRow } from './AccountRow'

export interface BucketAccountGroupProps {
  bucket: LedgerAccount['bucket']
  description: string
  accounts: LedgerAccount[]
  allBucketAccounts: LedgerAccount[]
  currency: string
  hideSensitive: boolean
  disabled?: boolean
  isDeleting: (id: string) => boolean
  isSyncing: (id: string) => boolean
  billRosters?: Map<string, AccountBillRosterType>
  /** Accounts whose details are showing. Held by the page so a link to an account can open it. */
  openAccountIds: ReadonlySet<string>
  onToggleAccount: (id: string) => void
  onAdd: (bucket: LedgerAccount['bucket']) => void
  onEdit: (account: LedgerAccount) => void
  onDelete: (id: string) => void
  onUpdateBalances: (bucket: LedgerAccount['bucket']) => void
  onNavigateToRecurring?: (recurringId: string) => void
  onClearCard?: (card: LedgerAccount) => void
  searchQuery?: string
  highlightedAccountId?: string | null
  /** How the bucket's balance is tied up; left out when nothing holds part of it. */
  availability?: BucketTiedMoney
}

export function BucketAccountGroup({
  bucket,
  description,
  accounts,
  allBucketAccounts,
  currency,
  hideSensitive,
  disabled = false,
  isDeleting,
  isSyncing,
  billRosters,
  openAccountIds,
  onToggleAccount,
  onAdd,
  onEdit,
  onDelete,
  onUpdateBalances,
  onNavigateToRecurring,
  onClearCard,
  searchQuery,
  highlightedAccountId,
  availability,
}: BucketAccountGroupProps) {
  const pagination = useClientPagination(accounts.length, 10, -1, accounts.findIndex(account => account.id === highlightedAccountId))
  const visibleAccounts = accounts.slice(pagination.start, pagination.end)
  const openCount = allBucketAccounts.filter(account => !account.isArchived).length
  const totalBalance = allBucketAccounts.reduce((sum, account) => sum + account.remaining, 0)
  const hasAnyAccounts = allBucketAccounts.length > 0
  const cardSplit = splitBucketCards(allBucketAccounts)
  const tied = !!availability && availability.goals + availability.bills > 0
  const amount = (value: number) => (
    <SensitiveAmount value={value} isMasked={hideSensitive} formatFn={money => formatCurrencyVal(money, currency)} className="font-semibold text-foreground tabular-nums" />
  )

  return (
    <div
      id={`bucket-account-group-${bucket}`}
      // `clip`, not `hidden`: it keeps the pinned heading inside the rounded corners without
      // becoming a scroll container, which would stop the heading pinning to the page.
      className={cn(panelClass, 'min-w-0 overflow-clip px-4 sm:px-5', !hasAnyAccounts && 'border-dashed')}
    >
      {/* The heading stays put while its accounts scroll, under the phone's top bar. */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-10 -mx-4 flex min-h-13 items-center gap-2 border-b border-border/60 bg-card px-4 sm:top-0 sm:-mx-5 sm:px-5">
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: getCategoryChartColor(bucket) }} />
        <h4 className="min-w-0 flex-1 truncate text-subsection text-foreground">{bucket}</h4>
        <span className="sr-only">Bucket total</span>
        <SensitiveAmount
          value={totalBalance}
          isMasked={hideSensitive}
          formatFn={value => formatCurrencyVal(value, currency)}
          className="shrink-0 text-subsection text-foreground tabular-nums"
        />
        {hasAnyAccounts && (
          <OverflowMenu
            entityLabel={`${bucket} accounts`}
            disabled={disabled || hideSensitive}
            items={[
              { label: 'Add account', icon: Plus, onSelect: () => onAdd(bucket) },
              ...(openCount > 0 ? [{ label: 'Update balances', icon: PencilLine, onSelect: () => onUpdateBalances(bucket) }] : []),
            ]}
            className="-mr-2 text-muted-foreground"
          />
        )}
      </div>

      {!hasAnyAccounts ? (
        <EmptyState
          density="compact"
          title={`No accounts added for ${bucket} yet.`}
          description={description}
          actions={(
            <Button variant="secondary" size="sm" onClick={() => onAdd(bucket)} disabled={disabled || hideSensitive}>
              <Plus className="size-3.5" aria-hidden="true" />
              Add the first account
            </Button>
          )}
        />
      ) : accounts.length === 0 ? (
        <p className="py-5 text-center text-label text-muted-foreground">
          {searchQuery ? `No accounts in ${bucket} match "${searchQuery}".` : `No accounts in ${bucket}.`}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-border/60">
            {visibleAccounts.map(account => (
              <AccountRow
                key={account.id}
                account={account}
                currency={currency}
                hideSensitive={hideSensitive}
                disabled={disabled}
                isDeleting={isDeleting(account.id)}
                isSyncing={isSyncing(account.id)}
                roster={billRosters?.get(account.id)}
                isOpen={openAccountIds.has(account.id)}
                onToggle={onToggleAccount}
                onEdit={onEdit}
                onDelete={onDelete}
                onNavigateToRecurring={onNavigateToRecurring}
                onClearCard={onClearCard}
              />
            ))}
          </ul>
          {accounts.length > pagination.pageSize && (
            <DataTablePagination
              centerOnMobile
              currentPage={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={accounts.length}
              totalPages={pagination.totalPages}
              showPageSize={false}
              onPageChange={pagination.setPage}
              onPageSizeChange={() => undefined}
            />
          )}
        </>
      )}

      {/* Kept at the foot so every bucket's first account lines up horizontally across the grid. */}
      {hasAnyAccounts && (cardSplit || tied) && (
        <div className="-mx-4 space-y-1 border-t border-border/60 px-4 py-3 text-caption text-muted-foreground sm:-mx-5 sm:px-5">
          {tied && availability && (
            <>
              <dl className="flex flex-wrap gap-x-4 gap-y-1">
                {availability.goals > 0 && (
                  <div className="flex min-w-0 gap-1.5">
                    <dt className="min-w-0">
                      Set aside for {hideSensitive ? 'commitments' : nameList(availability.commitments)}
                    </dt>
                    <dd>{amount(availability.goals)}</dd>
                  </div>
                )}
                {availability.bills > 0 && <div className="flex gap-1.5"><dt>Bills still due</dt><dd>{amount(availability.bills)}</dd></div>}
                <div className="flex gap-1.5"><dt>Free to spend</dt><dd>{amount(availability.free)}</dd></div>
              </dl>
              {availability.short > 0 && !hideSensitive && (
                <p className="font-medium text-amber-700 dark:text-amber-300">
                  {bucket} is {formatCurrencyVal(availability.short, currency)} short of what it holds back. Add money here, or move some in from another bucket.
                </p>
              )}
            </>
          )}
          {/* The total already counts card debt; this line shows the two halves so the total is
              never mistaken for cash in hand. */}
          {cardSplit && <p>{amount(cardSplit.cash)} in accounts · {amount(cardSplit.owed)} owed on cards</p>}
          {cardSplit?.isShort && !hideSensitive && (
            <p className="font-medium text-amber-700 dark:text-amber-300">
              Your {bucket} accounts can't pay off its cards in full today.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** "Holiday", "Holiday and Car service", "Holiday, Car service and 2 more". */
function nameList(names: readonly string[]): string {
  if (names.length === 0) return 'commitments'
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`
}
