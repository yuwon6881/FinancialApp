import { useId } from 'react'
import { ChevronDown, CircleHelp } from 'lucide-react'
import type { LedgerAccount } from '../../../types'
import type { AccountBillRoster as AccountBillRosterType } from '../../../lib/accountBillRoster'
import { accountRowStatus } from '../../../lib/accountRowStatus'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { cardOwed, isCreditCard } from '../../../lib/creditCards'
import { cn, formatCurrencyVal } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { CollapsibleBody } from '../../ui/CollapsibleBody'
import { RowSyncStatus } from '../../ui/RowSyncBadge'
import { SensitiveAmount } from '../../ui/SensitiveAmount'
import { AccountDetails } from './AccountDetails'
import { ACCOUNT_KIND_ICONS, ACCOUNT_KIND_LABELS } from './accountOptions'

const STATUS_TONES = {
  quiet: 'text-muted-foreground',
  attention: 'text-amber-700 dark:text-amber-300',
  problem: 'text-red-600 dark:text-red-400',
} as const

export interface AccountRowProps {
  account: LedgerAccount
  currency: string
  hideSensitive: boolean
  disabled?: boolean
  isDeleting: boolean
  isSyncing: boolean
  roster?: AccountBillRosterType
  isOpen: boolean
  onToggle: (id: string) => void
  onEdit: (account: LedgerAccount) => void
  onDelete: (id: string) => void
  onNavigateToRecurring?: (recurringId: string) => void
  onClearCard?: (card: LedgerAccount) => void
}

/**
 * One line per account, the way a bank lists them: its name and balance, then its kind with the one
 * thing worth knowing now. The whole line opens the rest in place: a card's credit and statement,
 * the bills paid from here, and what can be done to the account.
 */
export function AccountRow({
  account,
  currency,
  hideSensitive,
  disabled = false,
  isDeleting,
  isSyncing,
  roster,
  isOpen,
  onToggle,
  onEdit,
  onDelete,
  onNavigateToRecurring,
  onClearCard,
}: AccountRowProps) {
  const summaryId = useId()
  const detailsId = useId()
  const AccountIcon = ACCOUNT_KIND_ICONS[account.kind] ?? CircleHelp
  const bucketColor = getCategoryChartColor(account.bucket)
  const owed = cardOwed(account)
  // A card's balance reads as what is owed; its signed figure is still what the bucket counts.
  const cardNote = !isCreditCard(account) ? null : owed > 0 ? 'Owed' : account.remaining >= 0.005 ? 'In credit' : null
  const status = accountRowStatus(account, { roster, hideSensitive })

  return (
    // The scroll margin clears the pinned bucket heading when a link or the keyboard lands here.
    <li id={`account-row-${account.id}`} className={cn('scroll-mt-32 sm:scroll-mt-16', account.isArchived && 'opacity-70')}>
      <div className="relative -mx-4 px-4 py-2.5 transition-colors has-[>button:hover]:bg-surface-2/60 sm:-mx-5 sm:px-5">
        <Button
          variant="tertiary"
          onClick={() => onToggle(account.id)}
          aria-expanded={isOpen}
          aria-controls={detailsId}
          aria-label={`Details for ${account.name}`}
          aria-describedby={summaryId}
          className="absolute inset-0 z-0 size-full min-h-0 rounded-none p-0 hover:bg-transparent focus-visible:-outline-offset-2"
        />
        <div id={summaryId} className="pointer-events-none relative flex flex-wrap items-center gap-x-3 gap-y-1">
          <span
            className="grid size-9 shrink-0 place-items-center rounded-full"
            style={{ backgroundColor: `color-mix(in srgb, ${bucketColor} 14%, transparent)`, color: bucketColor }}
            aria-hidden="true"
          >
            <AccountIcon className="size-[1.125rem]" />
          </span>
          {/* At least 8rem for the name: on a narrow phone with large text and a long balance, the
              balance moves under the name rather than squeezing it to a letter per line. */}
          <div className="min-w-0 flex-1 basis-32">
            <span title={account.name} className={cn('line-clamp-2 block min-w-0 break-words text-body font-medium', account.isArchived ? 'text-muted-foreground line-through decoration-border' : 'text-foreground')}>
              {account.name}
            </span>
            <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
              <span className="truncate">
                {/* A phone has room for one of the two, and the icon already says the kind. */}
                <span className={status ? 'max-sm:sr-only' : undefined}>
                  {ACCOUNT_KIND_LABELS[account.kind] ?? account.kind}{status && ' · '}
                </span>
                {status && <span className={cn('max-sm:inline-block max-sm:first-letter:uppercase', STATUS_TONES[status.tone])}>{status.text}</span>}
              </span>
              <RowSyncStatus
                isDeleting={isDeleting}
                isSyncing={isSyncing}
                isPending={account.isPendingSync}
                entityLabel="account"
              />
            </div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-3">
          <div className="text-right">
            <SensitiveAmount
              value={cardNote === 'Owed' ? owed : account.remaining}
              isMasked={hideSensitive}
              formatFn={value => formatCurrencyVal(value, currency)}
              className={cn(
                'block text-body font-semibold tabular-nums',
                account.isArchived ? 'text-muted-foreground' : !cardNote && account.remaining < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground',
              )}
            />
            {cardNote && <span className="mt-0.5 block text-caption text-muted-foreground">{cardNote}</span>}
          </div>
          <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-enter) ease-fluid', isOpen && 'rotate-180')} />
          </div>
        </div>
      </div>

      <CollapsibleBody id={detailsId} open={isOpen} lazy>
        <AccountDetails
          account={account}
          currency={currency}
          hideSensitive={hideSensitive}
          disabled={disabled || isDeleting}
          roster={roster}
          onEdit={onEdit}
          onDelete={onDelete}
          onNavigateToRecurring={onNavigateToRecurring}
          onClearCard={onClearCard}
        />
      </CollapsibleBody>
    </li>
  )
}
