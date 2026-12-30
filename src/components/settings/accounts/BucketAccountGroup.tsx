import { ChevronDown, PencilLine, Plus } from 'lucide-react'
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
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-10 -mx-4 flex min-h-13 flex-wrap items-center gap-x-2 border-b border-border/60 bg-card px-4 sm:top-0 sm:-mx-5 sm:px-5">
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: getCategoryChartColor(bucket) }} />
        <h4 className="min-w-0 flex-1 basis-20 truncate py-2.5 text-subsection text-foreground">{bucket}</h4>
        {/* A very large total moves to its own line rather than cutting the bucket's name. */}
        <span className="ml-auto flex shrink-0 items-center gap-2">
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
        </span>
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
            <TiedMoney availability={availability} bucket={bucket} masked={hideSensitive} currency={currency} />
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

/**
 * How the bucket's balance is tied up, as label and amount rows: amounts sit on the right and never
 * shorten, labels give way. The set-aside row opens to each name in full (with what each holds when
 * there are several, which read as a count), so a long name or list never crowds the card.
 */
function TiedMoney({ availability, bucket, masked, currency }: {
  availability: BucketTiedMoney
  bucket: string
  masked: boolean
  currency: string
}) {
  const { held } = availability
  const amount = (value: number, tone = 'font-semibold text-foreground') => (
    <SensitiveAmount value={value} isMasked={masked} formatFn={money => formatCurrencyVal(money, currency)} className={cn('shrink-0 whitespace-nowrap tabular-nums', tone)} />
  )
  const setAsideLabel = masked || held.length === 0
    ? 'Set aside'
    : held.length === 1 ? `Set aside for ${held[0].name}` : `Set aside for ${held.length} commitments`
  const row = 'flex min-h-6 items-baseline justify-between gap-3'
  return (
    <div className="space-y-0.5">
      {availability.goals > 0 && (held.length > 0 && !masked ? (
        <details className="group/held">
          <summary className={cn(row, 'cursor-pointer list-none rounded-sm [&::-webkit-details-marker]:hidden')}>
            <span className="flex min-w-0 items-center gap-1">
              <span className="truncate">{setAsideLabel}</span>
              <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 transition-transform group-open/held:rotate-180" />
            </span>
            {amount(availability.goals)}
          </summary>
          <ul className="mt-1 mb-1.5 space-y-1 border-l border-border/70 pl-3">
            {held.map((commitment, index) => (
              <li key={`${commitment.name}-${index}`} className={row}>
                <span className="min-w-0 [overflow-wrap:anywhere]">{commitment.name}</span>
                {held.length > 1 && amount(commitment.amount, 'text-muted-foreground')}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <div className={row}>
          <span className="min-w-0 truncate">{setAsideLabel}</span>
          {amount(availability.goals)}
        </div>
      ))}
      {availability.bills > 0 && <div className={row}><span className="min-w-0 truncate">Bills still due</span>{amount(availability.bills)}</div>}
      <div className={row}><span className="min-w-0 truncate">Free to spend</span>{amount(availability.free)}</div>
      {availability.short > 0 && !masked && (
        <div className="pt-1 text-amber-700 dark:text-amber-300">
          <div className={cn(row, 'font-medium')}>
            <span className="min-w-0 truncate">Short</span>
            {amount(availability.short, 'font-semibold')}
          </div>
          <p className="text-amber-700/90 dark:text-amber-300/90">Add money to {bucket} to cover what it holds back.</p>
        </div>
      )}
    </div>
  )
}
