import type { ReactNode } from 'react'
import type { CycleSummary } from '../../lib/cycleSummary'
import { Badge } from '../ui/Badge'
import { InfoHint } from '../ui/InfoHint'
import { FigureRow } from './CycleSummaryCards'

type Envelope = CycleSummary['envelopes'][number]

const NEGATIVE = 'text-red-600 dark:text-red-400'

interface BucketsChapterProps {
  summary: CycleSummary
  formatSensitive: (value: number) => ReactNode
}

/** Each bucket as a sum the reader can check, from what it carried over to what it closed with. */
export function BucketsChapter({ summary, formatSensitive }: BucketsChapterProps) {
  const signed = (value: number) => <>{value < 0 ? '−' : '+'}{formatSensitive(Math.abs(value))}</>
  const balance = (value: number) => <>{value < 0 && '−'}{formatSensitive(Math.abs(value))}</>

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {summary.envelopes.map(envelope => (
        <div key={envelope.name} data-testid={`recap-bucket-${envelope.name.toLowerCase()}`} className="rounded-control inset-group p-3.5">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0 truncate text-caption font-semibold text-foreground">{envelope.name}</span>
              <BucketBadge envelope={envelope} />
            </div>
            <div className="shrink-0 text-right">
              <span className={`block text-subsection tabular-nums ${envelope.remaining < 0 ? NEGATIVE : 'text-foreground'}`}>
                {balance(envelope.remaining)}
              </span>
              <span className="block text-caption tabular-nums text-muted-foreground">
                {envelope.netChange === 0 ? 'No change' : <>{signed(envelope.netChange)} this cycle</>}
              </span>
            </div>
          </div>
          <dl className="space-y-1.5">
            <FigureRow label="Carried over" value={balance(envelope.carriedOver)} className={envelope.carriedOver < 0 ? NEGATIVE : undefined} />
            <FigureRow label="Income added" value={signed(envelope.allocated)} />
            <FigureRow label="Spent" value={envelope.spent > 0 ? signed(-envelope.spent) : formatSensitive(0)} />
            {envelope.moves.map(move => <FigureRow key={move.kind} label={move.label} value={signed(move.amount)} />)}
            <FigureRow label="Carried forward" value={balance(envelope.remaining)} className={`font-semibold ${envelope.remaining < 0 ? NEGATIVE : ''}`} />
          </dl>
          {envelope.accounts.length > 0 && (
            <div className="mt-3 border-t border-border/60 pt-3">
              <div className="mb-2 flex items-center gap-1">
                <span className="text-label font-medium text-muted-foreground">Accounts at cycle close</span>
                <InfoHint label={`${envelope.name} account balances`} text="These account balances add up to what the bucket carried forward at the end of this cycle. What a credit card owes is taken off." />
              </div>
              <dl className="space-y-1.5">
                {envelope.accounts.map(account => (
                  <AccountRow key={account.id} account={account} formatSensitive={formatSensitive} balance={balance} />
                ))}
              </dl>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

function BucketBadge({ envelope }: { envelope: Envelope }) {
  if (envelope.overspent) return <Badge tone="urgent">Overspent</Badge>
  // Below zero from an earlier cycle, such as a card still being paid down: nothing was overspent now.
  if (envelope.remaining < 0) return <Badge tone="neutral">Below zero</Badge>
  // A reserve that shrank is worth saying even while plenty is left in it.
  if (envelope.name === 'Stability' && envelope.netChange < 0) return <Badge tone="warning">Drawn down</Badge>
  return null
}

function AccountRow({ account, formatSensitive, balance }: {
  account: Envelope['accounts'][number]
  formatSensitive: (value: number) => ReactNode
  balance: (value: number) => ReactNode
}) {
  // A card below zero is not an overdrawn account: it is what the card is owed.
  const owed = account.kind === 'CreditCard' && account.remaining < 0
  const notes = [account.kind === 'CreditCard' && 'Credit card', account.isArchived && 'Archived'].filter(Boolean)
  return (
    <FigureRow
      label={[account.name, ...notes].join(' · ')}
      value={owed ? <>{formatSensitive(Math.abs(account.remaining))} owed</> : balance(account.remaining)}
      className={!owed && account.remaining < 0 ? NEGATIVE : undefined}
    />
  )
}
