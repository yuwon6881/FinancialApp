import { Pencil, Trash2 } from 'lucide-react'
import type { LedgerAccount } from '../../../types'
import type { AccountBillRoster as AccountBillRosterType } from '../../../lib/accountBillRoster'
import { formatBillDueDate } from '../../../lib/accountBillRoster'
import { cardAvailableCredit, cardOwed, cardStatementDue, isCreditCard } from '../../../lib/creditCards'
import { cn, formatCurrencyVal } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { Meter } from '../../ui/Meter'
import { SensitiveAmount } from '../../ui/SensitiveAmount'
import { AccountBillRoster } from './AccountBillRoster'

interface AccountDetailsProps {
  account: LedgerAccount
  currency: string
  hideSensitive: boolean
  disabled: boolean
  roster?: AccountBillRosterType
  onEdit: (account: LedgerAccount) => void
  onDelete: (id: string) => void
  onNavigateToRecurring?: (recurringId: string) => void
  onClearCard?: (card: LedgerAccount) => void
}

/** What an opened account shows under its line: card credit, bills paid from it, and its actions. */
export function AccountDetails({
  account,
  currency,
  hideSensitive,
  disabled,
  roster,
  onEdit,
  onDelete,
  onNavigateToRecurring,
  onClearCard,
}: AccountDetailsProps) {
  return (
    <div className="space-y-3 pb-4 pt-1 sm:ml-12">
      {isCreditCard(account) && !account.isArchived && (
        <CardCredit account={account} currency={currency} hideSensitive={hideSensitive} disabled={disabled} onClearCard={onClearCard} />
      )}
      <AccountBillRoster
        roster={roster}
        currency={currency}
        hideSensitive={hideSensitive}
        onNavigateToRecurring={onNavigateToRecurring}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          variant="tertiary"
          size="sm"
          onClick={() => onDelete(account.id)}
          disabled={disabled}
          aria-label={`Delete ${account.name}`}
          className="text-destructive"
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          Delete
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onEdit(account)} disabled={disabled} aria-label={`Edit ${account.name}`}>
          <Pencil className="size-3.5" aria-hidden="true" />
          Edit
        </Button>
      </div>
    </div>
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
          tone={availableCredit < 0 ? 'bg-destructive' : 'bg-foreground/50'}
          label={`${account.name} credit used`}
          valueHidden={hideSensitive}
        />
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        {availableCredit !== null && (
          <dl className="grid min-w-0 grid-cols-2 gap-x-5">
            <div className="min-w-0">
              <dt className="text-caption text-muted-foreground">{availableCredit < 0 ? 'Over limit by' : 'Available credit'}</dt>
              <dd className={cn('mt-0.5 text-label font-semibold tabular-nums', availableCredit < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>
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
            <dd className="mt-0.5 text-label font-semibold tabular-nums text-foreground">{statementDue > 0 ? money(statementDue) : 'Paid'}</dd>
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
