import { AlertTriangle } from 'lucide-react'
import { describeOutflowWarning, type BucketImpact, type BucketOutflowWarning } from '../../../lib/transactionBucketWarnings'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { cn, formatCurrencyVal } from '../../../lib/utils'
import { AmountText } from '../../ui/AmountText'
import { BeforeAfter } from '../../ui/BeforeAfter'
import { Checkbox } from '../../ui/Checkbox'

/**
 * The effect before the commit: what the bucket this comes out of has left this cycle, what it will
 * have once this is saved, and, when that is not enough, how short it leaves what the bucket still
 * has to cover. One object, so the figure and the reason for the caution are read together. The
 * amber stays in the icon's well; red is kept for a bucket this takes below zero.
 */
export function BucketImpactCard({ impact, warning, currency, masked, commitmentTransfer }: {
  impact: BucketImpact
  warning?: BucketOutflowWarning | null
  currency: string
  masked: boolean
  /**
   * A transfer that takes money set aside for commitments. It is a choice rather than a record of
   * money already spent, so it waits for this tick; an expense only warns.
   */
  commitmentTransfer?: { required: boolean; confirmed: boolean; setConfirmed: (confirmed: boolean) => void }
}) {
  const overdrawn = !masked && impact.after < 0
  const notice = !masked && warning ? describeOutflowWarning(warning, value => formatCurrencyVal(value, currency), { mustConfirm: commitmentTransfer?.required }) : null
  return (
    <div className="rounded-control inset-group">
      <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-3 text-label">
        <span className="flex items-center gap-2 text-muted-foreground">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: getCategoryChartColor(impact.bucket) }} />
          <span><span className="font-medium text-foreground">{impact.bucket}</span> left this cycle</span>
        </span>
        <BeforeAfter
          changed
          before={<AmountText value={impact.before} currency={currency} isMasked={masked} />}
          after={<AmountText value={impact.after} currency={currency} isMasked={masked} />}
          afterClassName={cn(overdrawn && 'text-red-600 dark:text-red-400')}
        />
      </div>
      {notice && (
        <div role="alert" className="mx-3.5 flex items-start gap-3 border-t border-foreground/10 py-3">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-amber-500/12 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
            <AlertTriangle className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-body font-semibold tabular-nums text-foreground">{notice.title}</p>
            <p className="mt-0.5 text-caption text-muted-foreground">{notice.detail}</p>
            {commitmentTransfer?.required && (
              <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2.5 text-label text-foreground lg:min-h-9">
                <Checkbox
                  checked={commitmentTransfer.confirmed}
                  onChange={event => commitmentTransfer.setConfirmed(event.target.checked)}
                />
                Move it anyway
              </label>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
