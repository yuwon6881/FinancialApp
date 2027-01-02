import { Settings } from 'lucide-react'
import type { CategorySummary } from '../../types'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { sharePercent } from '../../lib/financialPlanMetrics'
import { roundMoney } from '../../lib/money'
import { cn } from '../../lib/utils'
import { AlertBanner } from '../ui/AlertBanner'
import { Badge } from '../ui/Badge'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { SensitiveAmount } from '../ui/SensitiveAmount'
import { ACCOUNT_KIND_ICONS, ACCOUNT_KIND_LABELS } from '../settings/accounts/accountOptions'

interface BucketAccountsSheetProps {
  bucket: CategorySummary | null
  onClose: () => void
  isCurrentCycle: boolean
  /** The cycle has not started, so its balances are not closing ones. */
  isUpcomingCycle?: boolean
  cycleLabel: string
  amountsMasked: boolean
  formatCurrency: (value: number) => string
  onNavigateToAccounts?: (targetIdOrBucket?: string | null) => void
}

const NEGATIVE_BALANCE = 'text-red-600 dark:text-red-400'

/** The accounts that make up one bucket's balance, each a step away from its settings. */
export function BucketAccountsSheet({
  bucket,
  onClose,
  isCurrentCycle,
  isUpcomingCycle = false,
  cycleLabel,
  amountsMasked,
  formatCurrency,
  onNavigateToAccounts,
}: BucketAccountsSheetProps) {
  if (!bucket) return null
  const accounts = bucket.accounts ?? []
  const color = getCategoryChartColor(bucket.name)
  const total = roundMoney(accounts.reduce((sum, account) => sum + account.remaining, 0))
  const owesOnCard = !amountsMasked && accounts.some(account => account.kind === 'CreditCard' && account.remaining < 0)
  const [balanceLabel, totalLabel] = isCurrentCycle
    ? ['Current balance', 'Total accounts balance']
    : isUpcomingCycle
      ? ['Balance so far', 'Total balance so far']
      : ['Balance at close', 'Total balance at close']
  const accountCount = `${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'}`

  return (
    <BottomSheet
      isOpen
      onClose={onClose}
      description={cycleLabel}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <span className="truncate">{bucket.name} Account Balances</span>
        </span>
      }
      headerActions={<Badge>{sharePercent(bucket.allocation)} Allocation</Badge>}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {onNavigateToAccounts && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                onNavigateToAccounts(bucket.name)
                onClose()
              }}
            >
              <Settings className="size-3.5" aria-hidden="true" />
              Manage {bucket.name} in Settings
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onClose} className="ml-auto">
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-3 pt-2">
        {!isCurrentCycle && (
          <AlertBanner variant="info">
            Account editing and corrections use today's balance, not this cycle's{isUpcomingCycle ? '' : ' closing balance'}. Any correction posts to today's cycle.
          </AlertBanner>
        )}
        <div className="overflow-hidden rounded-control inset-group">
          <div className="flex items-center justify-between gap-2 px-4 pb-1 pt-3 text-caption text-muted-foreground">
            <span>Account</span>
            <span>{balanceLabel}</span>
          </div>
          <ul className="divide-y divide-border/60">
            {accounts.map(account => {
              const Icon = ACCOUNT_KIND_ICONS[account.kind ?? 'Other'] ?? ACCOUNT_KIND_ICONS.Other
              const isCard = account.kind === 'CreditCard'
              // A card below zero is not an overdrawn account: it is what the card is owed.
              const isOwed = isCard && !amountsMasked && account.remaining < 0
              return (
                <li key={account.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="grid size-8 shrink-0 place-items-center rounded-[0.625rem]"
                      style={{ backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`, color }}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={cn('truncate text-body font-medium', account.isArchived ? 'text-muted-foreground line-through decoration-border' : 'text-foreground')}>
                          {account.name}
                        </span>
                        {account.isArchived && <Badge>Closed</Badge>}
                      </span>
                      {isCard && <span className="block text-caption text-muted-foreground">{ACCOUNT_KIND_LABELS.CreditCard}</span>}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-right">
                      <SensitiveAmount
                        value={isOwed ? -account.remaining : account.remaining}
                        isMasked={amountsMasked}
                        formatFn={formatCurrency}
                        className={cn('block text-body font-medium tabular-nums', !amountsMasked && !isOwed && account.remaining < 0 ? NEGATIVE_BALANCE : 'text-foreground')}
                      />
                      {isOwed && <span className="block text-caption text-muted-foreground">Owed</span>}
                    </span>
                    {onNavigateToAccounts && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          onNavigateToAccounts(account.id)
                          onClose()
                        }}
                        title={`Edit ${account.name} in Settings`}
                        aria-label={`Edit ${account.name} in Settings`}
                      >
                        Edit
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <div className="flex items-center justify-between gap-2 border-t border-border/60 px-4 py-3">
            <span className="min-w-0">
              <span className="flex min-w-0 items-center gap-2 text-label text-foreground">
                <span className="whitespace-nowrap">{totalLabel}</span>
                <Badge>{accountCount}</Badge>
              </span>
              {owesOnCard && <span className="mt-0.5 block text-caption text-muted-foreground">What a card is owed is taken off.</span>}
            </span>
            <SensitiveAmount
              value={total}
              isMasked={amountsMasked}
              formatFn={formatCurrency}
              className={cn('shrink-0 text-subsection tabular-nums', !amountsMasked && total < 0 ? NEGATIVE_BALANCE : 'text-foreground')}
            />
          </div>
        </div>
      </div>
    </BottomSheet>
  )
}
