import { useRef } from 'react'
import { Pencil, Trash2 } from 'lucide-react'
import type { LedgerAccount } from '../../../types'
import type { AccountBillRoster as AccountBillRosterType } from '../../../lib/accountBillRoster'
import { formatBillDueDate } from '../../../lib/accountBillRoster'
import { cardAvailableCredit, cardOwed, cardStatementDue, isCreditCard } from '../../../lib/creditCards'
import { cn, formatCurrencyVal } from '../../../lib/utils'
import { AmountText } from '../../ui/AmountText'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { Meter } from '../../ui/Meter'
import { RowSyncStatus } from '../../ui/RowSyncBadge'
import { SensitiveAmount } from '../../ui/SensitiveAmount'
import { AccountBillRoster } from './AccountBillRoster'
import { ACCOUNT_KIND_LABELS } from './accountOptions'

interface AccountDetailSheetProps {
  /** The opened account, or null while none is. */
  account: LedgerAccount | null
  currency: string
  hideSensitive: boolean
  disabled: boolean
  isSyncing: boolean
  roster?: AccountBillRosterType
  onClose: () => void
  onEdit: (account: LedgerAccount) => void
  onDelete: (id: string) => void
  onNavigateToRecurring?: (recurringId: string) => void
  onClearCard?: (card: LedgerAccount) => void
}

/** What a balance is, in the words of someone looking at it. Hidden amounts keep their direction hidden too. */
function balanceLabel(account: LedgerAccount, hideSensitive: boolean): string {
  if (hideSensitive) return 'Balance'
  if (!isCreditCard(account)) return account.remaining <= -0.005 ? 'Overdrawn' : 'Balance'
  if (cardOwed(account) > 0) return 'Owed'
  return account.remaining >= 0.005 ? 'In credit' : 'Balance'
}

/**
 * Everything about one account, over the list rather than inside it, so the list never moves: its
 * balance, a card's credit and statement, the bills paid from it, and what can be done to it.
 */
export function AccountDetailSheet({
  account,
  currency,
  hideSensitive,
  disabled,
  isSyncing,
  roster,
  onClose,
  onEdit,
  onDelete,
  onNavigateToRecurring,
  onClearCard,
}: AccountDetailSheetProps) {
  // Focus starts on the balance. The first button may be Pay card or Delete, and neither should be
  // one stray Enter away from opening the account.
  const balanceRef = useRef<HTMLDivElement>(null)
  const label = account && balanceLabel(account, hideSensitive)
  return (
    <BottomSheet
      isOpen={account !== null}
      onClose={onClose}
      maxWidthClassName="max-w-lg"
      initialFocusRef={balanceRef}
      title={account && <span className="break-words">{account.name}</span>}
      description={account && (
        <span className="flex items-center gap-1.5">
          {[ACCOUNT_KIND_LABELS[account.kind] ?? account.kind, account.bucket, ...(account.isArchived ? ['Closed'] : [])].join(' · ')}
          <RowSyncStatus isSyncing={isSyncing} isPending={account.isPendingSync} entityLabel="account" />
        </span>
      )}
      footer={account && (
        <div className="flex items-center justify-end gap-2">
          <Button variant="tertiary" onClick={() => onDelete(account.id)} disabled={disabled} aria-label={`Delete ${account.name}`} className="text-destructive">
            <Trash2 className="size-4" aria-hidden="true" />
            Delete
          </Button>
          <Button variant="secondary" onClick={() => onEdit(account)} disabled={disabled} aria-label={`Edit ${account.name}`}>
            <Pencil className="size-4" aria-hidden="true" />
            Edit
          </Button>
        </div>
      )}
    >
      {account && (
        <div className="space-y-5">
          <div ref={balanceRef} tabIndex={-1} className="outline-none">
            <p className="text-label text-muted-foreground">{label}</p>
            <AmountText
              value={Math.abs(account.remaining)}
              currency={currency}
              isMasked={hideSensitive}
              className={cn('mt-0.5 block text-title', label === 'Overdrawn' ? 'text-red-600 dark:text-red-400' : 'text-foreground')}
            />
          </div>
          {isCreditCard(account) && !account.isArchived && (
            <CardCredit account={account} currency={currency} hideSensitive={hideSensitive} disabled={disabled} onClearCard={onClearCard} />
          )}
          <AccountBillRoster
            roster={roster}
            currency={currency}
            hideSensitive={hideSensitive}
            onNavigateToRecurring={onNavigateToRecurring}
          />
        </div>
      )}
    </BottomSheet>
  )
}

/** A card's borrowing room and statement, as label-over-value pairs, with Pay card beside them. */
function CardCredit({ account, currency, hideSensitive, disabled, onClearCard }: {
  account: LedgerAccount
  currency: string
  hideSensitive: boolean
  disabled: boolean
  onClearCard?: (card: LedgerAccount) => void
}) {
  const owed = cardOwed(account)
  const availableCredit = cardAvailableCredit(account)
  const statementDue = cardStatementDue(account)
  const canPay = owed > 0 && onClearCard !== undefined
  const overLimit = !hideSensitive && availableCredit !== null && availableCredit < 0
  // An unrecorded limit is unknown, so nothing is said about it rather than showing zero.
  if (availableCredit === null && statementDue === null && !canPay) return null
  const money = (value: number) => (
    <SensitiveAmount value={value} isMasked={hideSensitive} formatFn={amount => formatCurrencyVal(amount, currency)} />
  )

  return (
    <div className="space-y-3 rounded-control inset-group p-3">
      {/* With nothing owed the bar has no fill and only reads as an empty strip. */}
      {availableCredit !== null && owed > 0 && (
        <Meter
          size="sm"
          percent={account.creditLimit ? (owed / account.creditLimit) * 100 : 0}
          tone={overLimit ? 'bg-destructive' : 'bg-foreground/50'}
          label={`${account.name} credit used`}
          valueHidden={hideSensitive}
        />
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        {availableCredit !== null && (
          <dl className="grid min-w-0 grid-cols-2 gap-x-5">
            <div className="min-w-0">
              <dt className="text-caption text-muted-foreground">{overLimit ? 'Over limit by' : 'Available credit'}</dt>
              <dd className={cn('mt-0.5 text-label font-semibold tabular-nums', overLimit ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
                {money(Math.abs(availableCredit))}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-caption text-muted-foreground">Credit limit</dt>
              <dd className="mt-0.5 text-label font-semibold tabular-nums text-foreground">{money(account.creditLimit!)}</dd>
            </div>
          </dl>
        )}
        {statementDue !== null && (
          <dl className="min-w-0">
            <dt className="text-caption text-muted-foreground">Statement · closed {formatBillDueDate(account.statementDate) ?? ''}</dt>
            <dd className="mt-0.5 text-label font-semibold tabular-nums text-foreground">{statementDue > 0 || hideSensitive ? money(statementDue) : 'Paid'}</dd>
          </dl>
        )}
        {canPay && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onClearCard(account)}
            disabled={disabled || hideSensitive}
            aria-label={`Pay ${account.name}`}
            className="ml-auto"
          >
            Pay card
          </Button>
        )}
      </div>
    </div>
  )
}
