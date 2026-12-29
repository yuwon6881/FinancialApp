import { useState } from 'react'
import { Minus, Pencil, Plus, Trash2, Users } from 'lucide-react'
import type { ReceiptSplitItem } from '../../lib/api'
import type { ReceiptShareCalculation } from '../../lib/receiptSplitCalculator'
import {
  MAX_SHARING_PEOPLE,
  MIN_SHARING_PEOPLE,
  NOT_MINE,
  shareLine,
  takeLine,
  type LineChoice,
} from '../../lib/receiptSplitPlan'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { Input } from '../ui/Input'
import { SwipeableRow } from '../ui/SwipeableRow'

interface Props {
  item: ReceiptSplitItem
  index: number
  currency: string
  /** The receipt quantity: the most of this line that can be yours. */
  maximum: number
  choice: LineChoice
  unitPrice: number | null
  /** This line costed on its own with the current choice, so the row shows what it adds to your share. */
  itemCalculation: ReceiptShareCalculation | undefined
  onChangeChoice: (index: number, choice: LineChoice) => void
  onUpdatePrice: (index: number, value: string) => void
  onRemove: (index: number) => void
}

function inputNumber(value: number | null): string {
  return value == null ? '' : String(Number(value.toFixed(6)))
}

const CHOICE_BUTTON = 'min-h-9 rounded-full px-3 text-caption font-medium lg:min-h-8'

/**
 * One scanned line: what it is, whether it is yours, and what it adds to your share.
 *
 * Three plain answers cover a shared table: not mine, mine (one or more of the line), or shared
 * between a number of people. "Not mine" keeps the line on the receipt, so a printed charge keeps
 * being spread over the whole bill; deleting a line is only for one the scan invented.
 *
 * A missing price is asked for right on the row. A readable one stays shown as printed until
 * "Edit price" is pressed, so a stray tap cannot change it.
 */
export function ReceiptSplitItemRow({
  item,
  index,
  currency,
  maximum,
  choice,
  unitPrice,
  itemCalculation,
  onChangeChoice,
  onUpdatePrice,
  onRemove,
}: Props) {
  const [editingPrice, setEditingPrice] = useState(false)
  const [priceEntry, setPriceEntry] = useState<string | null>(null)
  const isExcluded = choice.kind === 'none'
  const lowConfidence = item.confidence < 0.65
  const itemLabel = item.name.trim() || `Item ${index + 1}`
  const missingPrice = unitPrice == null
  // A line with no readable price costs nothing in the sum, but that is unknown, not free.
  const needsPrice = !isExcluded && (itemCalculation?.invalidSelectedItemIndexes.length ?? 0) > 0
  const extras = itemCalculation ? itemCalculation.total - itemCalculation.itemSubtotal : 0
  const showPriceInput = missingPrice || editingPrice
  const priceLine = missingPrice
    ? 'No readable price'
    : `${maximum > 1 ? `${maximum} × ` : ''}${formatCurrencyVal(unitPrice, currency)}`

  const shareText = choice.kind === 'shared'
    ? `Split ${choice.people} ways`
    : choice.kind === 'mine' && maximum > 1
      ? `${choice.count} of ${maximum}`
      : null

  return (
    <SwipeableRow
      variant="flush"
      actionsWidth={88}
      actions={(
        <Button variant="tertiary"
          type="button"
          onClick={() => onRemove(index)}
          className="flex h-full w-full items-center justify-center gap-1 bg-destructive px-3 text-caption font-semibold text-destructive-foreground hover:bg-destructive/90"
          aria-label={`Delete ${itemLabel}`}
        >
          <Trash2 className="size-4" /> Delete
        </Button>
      )}
      desktopActions={false}
      contentClassName={cn('group/line px-4 py-3.5', lowConfidence && 'bg-amber-500/6')}
    >
      <div className="flex items-start gap-3">
        <div className={cn('min-w-0 flex-1 transition-opacity', isExcluded && 'opacity-60')}>
          <div className="flex min-w-0 items-center gap-1.5">
            <h4 className="min-w-0 truncate text-body font-medium text-foreground">{itemLabel}</h4>
            {lowConfidence && (
              <span className="shrink-0 rounded-full bg-amber-500/12 px-1.5 text-micro text-amber-700 dark:text-amber-300">Check</span>
            )}
          </div>
          {!showPriceInput && (
            <p className="mt-0.5 flex min-w-0 items-center gap-1 text-caption text-muted-foreground tabular-nums">
              <span className="truncate">{priceLine}</span>
              <Button
                variant="tertiary"
                size="sm"
                type="button"
                onClick={() => setEditingPrice(true)}
                aria-label={`Edit price for item ${index + 1}`}
                className="-my-2 shrink-0 gap-1 px-2 text-caption font-medium text-muted-foreground hover:bg-transparent hover:text-foreground"
              >
                <Pencil className="size-3" aria-hidden="true" /> Edit
              </Button>
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-start gap-1">
          <div className="text-right">
            <p
              className={cn(
                'text-body font-semibold tabular-nums',
                isExcluded ? 'font-normal text-muted-foreground' : needsPrice ? 'text-amber-700 dark:text-amber-300' : 'text-foreground',
              )}
            >
              {isExcluded ? 'Not yours' : needsPrice ? 'Price needed' : formatCurrencyVal(itemCalculation?.total ?? 0, currency)}
            </p>
            {/* What the receipt's tax, service and discounts add to this line, so the row's figure
                never looks like a different price from the one printed. */}
            {!isExcluded && !needsPrice && Math.abs(extras) >= 0.005 && (
              <p className="text-micro text-muted-foreground tabular-nums">
                {extras < 0 ? 'less ' : 'incl. '}{formatCurrencyVal(Math.abs(extras), currency)} {extras < 0 ? 'discount' : 'tax & service'}
              </p>
            )}
          </div>
          {/* Delete sits on the line it removes; phones reach it by swiping the row instead. */}
          <IconButton
            variant="tertiary"
            type="button"
            onClick={() => onRemove(index)}
            label={`Delete ${itemLabel}`}
            tooltip="Delete this line"
            className="-mr-2 -mt-2 hidden shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:inline-flex"
          >
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      </div>

      {showPriceInput && (
        <div className="mt-2 flex items-center gap-2">
          <label htmlFor={`receipt-line-price-${index}`} className="text-caption text-muted-foreground">
            {maximum > 1 ? 'Price each' : 'Price'}
          </label>
          <Input
            id={`receipt-line-price-${index}`}
            aria-label={`Item ${index + 1} price`}
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={priceEntry ?? inputNumber(unitPrice)}
            onChange={event => {
              const value = event.target.value
              if (!/^\d{0,15}(?:\.\d{0,6})?$/.test(value)) return
              setPriceEntry(value)
              onUpdatePrice(index, value)
            }}
            onBlur={() => {
              setPriceEntry(null)
              if (unitPrice != null) setEditingPrice(false)
            }}
            controlSize="sm"
            className="w-28 text-right font-semibold"
          />
          {missingPrice && <span className="text-caption text-amber-700 dark:text-amber-300">Not readable on the receipt</span>}
        </div>
      )}

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label={`Whose is ${itemLabel}`} className="flex items-center gap-1 rounded-full bg-surface-2 p-0.5">
          <Button
            variant="tertiary"
            type="button"
            aria-pressed={isExcluded}
            onClick={() => onChangeChoice(index, NOT_MINE)}
            className={cn(CHOICE_BUTTON, isExcluded ? 'bg-card text-foreground shadow-xs hover:bg-card' : 'text-muted-foreground')}
          >
            Not mine
          </Button>
          <Button
            variant="tertiary"
            type="button"
            aria-pressed={choice.kind === 'mine'}
            onClick={() => onChangeChoice(index, choice.kind === 'mine' ? choice : takeLine())}
            className={cn(CHOICE_BUTTON, choice.kind === 'mine' ? 'bg-card text-foreground shadow-xs hover:bg-card' : 'text-muted-foreground')}
          >
            Mine
          </Button>
          <Button
            variant="tertiary"
            type="button"
            aria-pressed={choice.kind === 'shared'}
            onClick={() => onChangeChoice(index, choice.kind === 'shared' ? choice : shareLine())}
            className={cn(CHOICE_BUTTON, 'gap-1', choice.kind === 'shared' ? 'bg-card text-foreground shadow-xs hover:bg-card' : 'text-muted-foreground')}
          >
            <Users className="size-3.5" aria-hidden="true" /> Shared
          </Button>
        </div>

        {choice.kind === 'mine' && maximum > 1 && (
          <Stepper
            value={choice.count}
            text={shareText}
            canDecrease={choice.count > 1}
            canIncrease={choice.count < maximum}
            decreaseLabel={`Decrease quantity for item ${index + 1}`}
            increaseLabel={`Increase quantity for item ${index + 1}`}
            valueLabel={`Quantity for item ${index + 1}`}
            onDecrease={() => onChangeChoice(index, { kind: 'mine', count: choice.count - 1 })}
            onIncrease={() => onChangeChoice(index, { kind: 'mine', count: choice.count + 1 })}
          />
        )}
        {choice.kind === 'shared' && (
          <Stepper
            value={choice.people}
            text={shareText}
            canDecrease={choice.people > MIN_SHARING_PEOPLE}
            canIncrease={choice.people < MAX_SHARING_PEOPLE}
            decreaseLabel={`Fewer people sharing item ${index + 1}`}
            increaseLabel={`More people sharing item ${index + 1}`}
            valueLabel={`People sharing item ${index + 1}`}
            onDecrease={() => onChangeChoice(index, shareLine(choice.people - 1))}
            onIncrease={() => onChangeChoice(index, shareLine(choice.people + 1))}
          />
        )}
      </div>
    </SwipeableRow>
  )
}

function Stepper({
  value,
  text,
  canDecrease,
  canIncrease,
  decreaseLabel,
  increaseLabel,
  valueLabel,
  onDecrease,
  onIncrease,
}: {
  value: number
  text: string | null
  canDecrease: boolean
  canIncrease: boolean
  decreaseLabel: string
  increaseLabel: string
  valueLabel: string
  onDecrease: () => void
  onIncrease: () => void
}) {
  return (
    <div className="flex shrink-0 items-center rounded-full bg-surface-2 p-0.5">
      <Button size="icon" variant="tertiary"
        type="button"
        onClick={onDecrease}
        disabled={!canDecrease}
        className="rounded-full text-foreground hover:bg-surface-3 disabled:opacity-30 lg:size-8"
        aria-label={decreaseLabel}
      >
        <Minus className="size-3.5" />
      </Button>
      <span className="min-w-20 text-center text-label tabular-nums text-foreground">
        <span className="sr-only" aria-label={valueLabel}>{value}</span>
        <span aria-hidden="true">{text ?? value}</span>
      </span>
      <Button size="icon" variant="tertiary"
        type="button"
        onClick={onIncrease}
        disabled={!canIncrease}
        className="rounded-full text-foreground hover:bg-surface-3 disabled:opacity-30 lg:size-8"
        aria-label={increaseLabel}
      >
        <Plus className="size-3.5" />
      </Button>
    </div>
  )
}
