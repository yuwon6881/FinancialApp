import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { ForecastVerdict } from '../../lib/forecastOutlook'
import { formatForecastDate } from '../../lib/forecastScenario'
import { cn } from '../../lib/utils'
import { AmountText } from '../ui/AmountText'
import { Button } from '../ui/Button'

/** The answer the page exists for: what goes wrong first and by how much, or that nothing does. */
export function ForecastHeadline({ verdict, today, currency, onCover }: {
  verdict: ForecastVerdict
  today: string
  currency: string
  /** Opens a move that would cover the shortfall; omitted when no category has anything to spare. */
  onCover?: () => void
}) {
  const Icon = verdict.kind === 'clear' ? CheckCircle2 : AlertTriangle
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-3">
      <Icon aria-hidden="true" className={cn('mt-0.5 size-5 shrink-0',
        verdict.kind === 'clear' ? 'text-emerald-600 dark:text-emerald-400'
          : verdict.kind === 'below-zero' ? 'text-destructive' : 'text-amber-700 dark:text-amber-300')} />
      <div className="min-w-0 flex-[1_1_14rem]">
        <h2 className="text-section text-foreground">
          {verdict.kind === 'clear' ? 'Nothing goes below zero'
            : verdict.kind === 'commitments-short' ? `${verdict.bucket} can’t cover its commitments`
              : verdict.alreadyThere ? `${verdict.bucket} is below zero now`
                : `${verdict.bucket} goes below zero on ${formatForecastDate(verdict.date)}`}
        </h2>
        <p className="mt-0.5 text-body text-muted-foreground">
          {verdict.kind === 'clear' ? `Every category stays covered through ${formatForecastDate(verdict.until)}.`
            : verdict.kind === 'commitments-short'
              ? <>It’s <AmountText value={verdict.gap} currency={currency} /> short by {formatForecastDate(verdict.by)}.</>
              : <>Its lowest point is <AmountText value={verdict.lowest.balance} currency={currency} />{verdict.lowest.date === today ? ', today' : ` on ${formatForecastDate(verdict.lowest.date)}`}.</>}
        </p>
      </div>
      {onCover && (
        <Button type="button" variant="secondary" size="sm" aria-haspopup="dialog" className="ml-8 @md:ml-0" onClick={onCover}>Cover it</Button>
      )}
    </div>
  )
}
