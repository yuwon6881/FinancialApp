import { heldFor, splitHeldTotal, type BucketHold } from '../../../lib/balanceUpdate'
import { getCategoryChartColor } from '../../../lib/categoryColors'
import { formatCurrencyVal } from '../../../lib/utils'
import { BeforeAfter } from '../../ui/BeforeAfter'
import { Meter } from '../../ui/Meter'

interface BucketHoldPreviewProps {
  bucket: string
  before: number
  after: number
  hold: BucketHold
  currency: string
  /** Names the money held when the change would dip into it; shown in place of the split. */
  error?: string
}

/**
 * A bucket's money in two parts while a balance is being typed: what goals and unpaid bills hold,
 * which a balance never moves, and what is left free. The user types only what the bank shows.
 */
export function BucketHoldPreview({ bucket, before, after, hold, currency, error }: BucketHoldPreviewProps) {
  const money = (value: number) => formatCurrencyVal(value, currency)
  const { free: freeBefore } = splitHeldTotal(before, hold)
  const { free: freeAfter, short } = splitHeldTotal(after, hold)
  const covered = hold.committed > 0 ? (Math.min(hold.committed, Math.max(0, after)) / Math.max(hold.committed, after)) * 100 : 0

  return (
    <div className="space-y-2.5">
      <Meter
        size="sm"
        percent={covered}
        color={getCategoryChartColor(bucket)}
        label={`${money(hold.committed)} of ${bucket} reserved for ${heldFor(hold)}`}
      />
      <dl className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 text-caption">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <dt className="text-muted-foreground">Reserved for {heldFor(hold)}</dt>
          <dd className="font-semibold tabular-nums text-foreground">{money(hold.committed)}</dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <dt className="text-muted-foreground">Free to spend</dt>
          <dd><BeforeAfter before={money(freeBefore)} after={money(freeAfter)} changed={freeBefore !== freeAfter} /></dd>
        </div>
      </dl>
      {error
        ? <p role="alert" className="text-caption font-medium text-destructive">{error}</p>
        : short > 0 && (
          <p className="text-caption text-amber-700 dark:text-amber-300">
            {bucket} is still {money(short)} short of what its {heldFor(hold)} need.
          </p>
        )}
    </div>
  )
}
