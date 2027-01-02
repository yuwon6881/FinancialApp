import { Button } from '../../ui/Button'
import { formatCurrencyVal } from '../../../lib/utils'
import type { UnfinishedEntry } from './useUnfinishedEntry'

interface Props {
  entry: UnfinishedEntry
  currency: string
  onResume: () => void
}

/** Offers the entry that was cut off last time, on the blank one that has just been opened. */
export function UnfinishedEntryOffer({ entry, currency, onResume }: Props) {
  const amount = Number(entry.amount)
  const description = entry.description.trim()
  const amountText = Number.isFinite(amount) && amount > 0 ? formatCurrencyVal(amount, currency) : ''
  return (
    <section aria-label="Unfinished entry" className="flex items-center justify-between gap-3 rounded-control inset-group px-3.5 py-2">
      <div className="min-w-0">
        <p className="text-caption text-muted-foreground">Not finished last time</p>
        {/* A long name gives way, the amount never does: it is what tells two entries apart. */}
        <p className="flex min-w-0 gap-1.5 text-body text-foreground">
          {description && <span className="truncate">{description}</span>}
          {amountText && <span className="shrink-0 tabular-nums">{description && '· '}{amountText}</span>}
        </p>
      </div>
      <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={onResume}>Continue</Button>
    </section>
  )
}
