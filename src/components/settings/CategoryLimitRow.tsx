import { ChevronDown } from 'lucide-react'
import type { CategoryLimitProgress, TransactionCategory } from '../../types'
import { typedAmount } from '../../lib/math'
import { cn, formatCurrencyVal, getCurrencySymbol } from '../../lib/utils'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { ToggleButton } from '../ui/ToggleButton'
import { FormField } from '../ui/FormField'
import { Button } from '../ui/Button'
import { SensitiveMask } from '../ui/SensitiveAmount'
import { AmountText } from '../ui/AmountText'
import { CategoryIcon } from '../ui/CategoryIcon'
import { Meter } from '../ui/Meter'
import { statusForLimit } from '../../lib/categoryLimitProjection'

const METER_TONE = {
  Exceeded: 'bg-red-500',
  LimitReached: 'bg-amber-500',
  Watch: 'bg-amber-500',
} as const

interface CategoryLimitRowProps {
  category: TransactionCategory
  draft?: string | null
  error?: string
  expanded: boolean
  editorPrefix: string
  currency: string
  hideSensitive: boolean
  isSyncing: boolean
  suggested?: number
  cycleSpend: number
  progress?: CategoryLimitProgress
  onToggleExpanded: () => void
  onToggleTracking: () => void
  onChange: (value: string) => void
}

export function CategoryLimitRow({
  category, draft, error, expanded, editorPrefix, currency, hideSensitive, isSyncing,
  suggested, cycleSpend, progress, onToggleExpanded, onToggleTracking, onChange,
}: CategoryLimitRowProps) {
  const symbol = getCurrencySymbol(currency)
  const enabled = draft != null
  const spent = progress?.spent ?? cycleSpend
  const draftAmount = draft != null ? typedAmount(draft) : Number.NaN
  const limit = Number.isFinite(draftAmount) && draftAmount > 0 ? draftAmount : null
  const unchanged = limit != null && category.cycleLimit != null && Math.abs(limit - category.cycleLimit) < 0.005
  // One rule set with the dashboard: Watch always means projected to go over, never a share
  // already used, so a row without a projection can only be over, at, or within its limit.
  const status = unchanged && progress
    ? progress.status
    : limit != null
      ? statusForLimit(limit, spent, progress && {
        committed: progress.pendingCommitted,
        projected: progress.projectedSpend,
        confidence: progress.confidence ?? 'Normal',
      })
      : 'OnTrack'
  const over = limit != null ? spent - limit : 0
  const open = enabled && (expanded || Boolean(error))
  const editorId = `${editorPrefix}-${category.id}-editor`

  return (
    <li className={cn(open && 'bg-surface-2/40')}>
      <div className="flex items-center gap-1 pr-2 sm:pr-3">
        {(() => {
          const content = (
            <>
              <CategoryIcon category={category.name} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-medium text-foreground">{category.name}</span>
                <span className={cn('block truncate text-caption', enabled && status === 'Exceeded' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground')}>
                  {hideSensitive
                    ? (enabled ? 'Limit set' : 'No limit')
                    : enabled
                      ? (over > 0
                        ? <><AmountText value={over} currency={currency} /> over</>
                        : status === 'LimitReached'
                          ? <><AmountText value={spent} currency={currency} /> spent · limit reached</>
                          : status === 'Watch' && progress
                          ? (progress.spent <= 0 && progress.pendingCommitted > 0
                            ? <><AmountText value={spent} currency={currency} /> spent · projects <AmountText value={progress.projectedSpend} currency={currency} /></>
                            : <><AmountText value={spent} currency={currency} /> spent · on pace for <AmountText value={progress.projectedSpend} currency={currency} /></>)
                          : <><AmountText value={spent} currency={currency} /> spent</>)
                      : spent > 0
                        ? <>No limit · <AmountText value={spent} currency={currency} /> spent</>
                        : 'No limit'}
                </span>
              </span>
              {enabled && (
                <span className="flex shrink-0 items-center gap-1 text-body font-medium text-foreground tabular-nums">
                  {limit != null
                    ? <AmountText value={limit} currency={currency} isMasked={hideSensitive} />
                    : <span className="text-muted-foreground">Set</span>}
                  <ChevronDown aria-hidden="true" className={cn('hidden size-3.5 text-muted-foreground transition-transform duration-200 @xs:block', open && 'rotate-180')} />
                </span>
              )}
            </>
          )
          const rowClass = 'flex min-h-16 min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left sm:pl-5 lg:min-h-14'
          // Only a tracked category has an amount to edit, so only its row is a control.
          return enabled ? (
            <Button
              variant="tertiary"
              type="button"
              onClick={onToggleExpanded}
              aria-expanded={open}
              aria-controls={open ? editorId : undefined}
              className={cn(rowClass, 'h-auto justify-start rounded-none font-normal hover:bg-surface-2/60 active:scale-100')}
            >
              {content}
            </Button>
          ) : (
            <div className={rowClass}>{content}</div>
          )
        })()}
        <ToggleButton
          active={enabled}
          disabled={hideSensitive || isSyncing}
          label={`Track ${category.name} cycle spending`}
          className="size-6 shrink-0"
          mutationStatus={{ isSyncing, isPending: category.isPendingSync }}
          mutationEntityLabel="limit"
          onClick={onToggleTracking}
        />
      </div>
      {enabled && limit != null && (
        <div className="-mt-1.5 pb-3 pl-[3.75rem] pr-[3.75rem] sm:pl-16 sm:pr-16">
          <Meter
            size="sm"
            percent={(spent / limit) * 100}
            label={`${category.name} limit used this cycle`}
            valueHidden={hideSensitive}
            tone={status === 'OnTrack' ? 'bg-foreground/45' : METER_TONE[status]}
          />
        </div>
      )}

      {open && (
        <div id={editorId} className="animate-in fade-in px-4 pb-4 duration-150 sm:px-5">
          <div className="space-y-2 pl-11">
            <FormField
              label={<><span className="sr-only">{category.name}</span>{' '}Limit per cycle</>}
              required
              error={error}
            >
              {hideSensitive ? (
                <div className="flex h-11 items-center rounded-control bg-surface-2/70 px-3 lg:h-10">
                  <SensitiveMask />
                </div>
              ) : (
                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-3 z-10 text-label text-muted-foreground">
                    {symbol}
                  </span>
                  <SmartAmountInput
                    type="text"
                    inputMode="decimal"
                    disabled={isSyncing}
                    value={draft ?? ''}
                    onChange={event => onChange(event.target.value)}
                    placeholder="0.00"
                    className={cn('w-full pr-3 tabular-nums', symbol.length > 2 ? 'pl-12' : 'pl-9')}
                  />
                </div>
              )}
            </FormField>
            {!hideSensitive && suggested != null && suggested > 0 && (
              <Button type="button" variant="tertiary" size="sm" className="-ml-3" onClick={() => onChange(suggested.toFixed(2))}>
                Use recent average ({formatCurrencyVal(suggested, currency)})
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  )
}
