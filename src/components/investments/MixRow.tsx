import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import type { SleeveConstituent } from '../../lib/investmentSleeveBreakdown'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { CollapsibleBody } from '../ui/CollapsibleBody'
import { InteractiveCard } from '../ui/InteractiveCard'
import { SegmentedMeter } from '../ui/SegmentedMeter'

interface MixRowProps {
  label: string
  /** The bar's colour as a CSS value; a plan group shares it with the planner. */
  color: string
  /** The headline share, already worded: "62.4%", or a dash while unknown. */
  figure?: ReactNode
  /** The bar, out of the whole mix. Left out when there is nothing honest to draw. */
  meter?: { percent: number; target?: number; label: string }
  /** The quiet line under the bar: the money in it and any drift. */
  detail: ReactNode
  badge?: ReactNode
  holdings: SleeveConstituent[]
  masked: boolean
  money: (value?: number) => string
  onSelectHolding?: (holding: SleeveConstituent) => void
}

/**
 * One share of the mix: what it is, how much of the whole, and where the plan wants it (the tick on
 * the bar). The whole row opens the holdings inside it, in place; a holding opens its own details.
 */
export function MixRow({ label, color, figure, meter, detail, badge, holdings, masked, money, onSelectHolding }: MixRowProps) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const count = `${holdings.length} fund${holdings.length === 1 ? '' : 's'}`

  return (
    <li className="min-w-0">
      <div className="relative px-5 py-3 transition-colors has-[>button:hover]:bg-surface-2/60 sm:px-6">
        {holdings.length > 0 && (
          <Button
            variant="tertiary"
            onClick={() => setOpen(value => !value)}
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`${label}: ${count}`}
            className="absolute inset-0 z-0 size-full min-h-0 rounded-none p-0 hover:bg-transparent focus-visible:-outline-offset-2"
          />
        )}
        <div className="pointer-events-none relative grid grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 @3xl:grid-cols-[13rem_minmax(0,1fr)_8rem_1rem] @3xl:gap-x-5">
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <span className="truncate text-body font-medium text-foreground">{label}</span>
          </span>
          <span className="text-right text-body font-semibold tabular-nums text-foreground @3xl:col-start-3">{figure}</span>
          {holdings.length > 0 && (
            <ChevronDown aria-hidden="true" className={cn('size-4 text-muted-foreground transition-transform duration-(--duration-enter) ease-fluid @3xl:col-start-4', open && 'rotate-180')} />
          )}
          {/* Under the name on a phone; between the name and the share once a row has room. */}
          <div className="col-span-full min-w-0 @3xl:col-span-1 @3xl:col-start-2 @3xl:row-start-1">
            {meter && (
              <SegmentedMeter
                size="sm"
                className="mt-2 @3xl:mt-1"
                total={100}
                segments={[{ value: Math.min(100, meter.percent), color, label }]}
                markerPercent={meter.target}
                label={meter.label}
              />
            )}
            <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2">
              <p className="min-w-0 truncate text-caption text-muted-foreground">{detail}</p>
              {badge}
            </div>
          </div>
        </div>
      </div>

      <CollapsibleBody id={listId} open={open} lazy>
        <ul aria-label={`Inside ${label}`} className="mx-5 mb-4 divide-y divide-foreground/10 overflow-hidden rounded-control inset-group sm:mx-6">
          {holdings.map(holding => (
            <li key={`${holding.accountId}-${holding.instrumentId}`}>
              <InteractiveCard
                surface="plain"
                onClick={() => onSelectHolding?.(holding)}
                className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-2 text-caption hover:bg-surface-2 focus-visible:outline-offset-[-2px]"
              >
                <span className="truncate font-medium text-foreground">{holding.symbol} · {holding.name}</span>
                <span className="text-right font-medium tabular-nums text-foreground">{money(holding.valueApp)}</span>
                <span className="truncate text-muted-foreground">
                  {holding.accountName}{masked ? '' : ` · ${holding.shareOfSleeve === undefined ? 'share unavailable' : `${holding.shareOfSleeve.toFixed(1)}% of this`}`}
                </span>
                <span className={cn(
                  'text-right tabular-nums',
                  masked || holding.unrealisedProfitLossApp === undefined
                    ? 'text-muted-foreground'
                    : holding.unrealisedProfitLossApp >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400',
                )}>
                  {masked
                    ? '••••'
                    : holding.unrealisedProfitLossApp === undefined
                      ? 'Gain unavailable'
                      : `${money(holding.unrealisedProfitLossApp)} on paper`}
                </span>
              </InteractiveCard>
            </li>
          ))}
        </ul>
      </CollapsibleBody>
    </li>
  )
}
