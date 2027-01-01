import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button } from './Button'

export interface SegmentedChoiceOption<T extends string> {
  value: T
  label: ReactNode
  /** Overrides the visible label as the accessible name, e.g. "Last 3 cycles" for "3 cycles". */
  ariaLabel?: string
}

interface SegmentedChoiceProps<T extends string> {
  value: T | null
  onChange: (value: T) => void
  options: readonly SegmentedChoiceOption<T>[]
  /** Names the group, e.g. "Breakdown range". */
  label: string
  /** Every option takes an equal share of the row, so a short label never leaves a lopsided pill. */
  fill?: boolean
  className?: string
}

/**
 * The segmented look of `Tabs variant="segmented"` as a group of pressed-state toggles rather than a
 * tablist, for a choice that changes the same content instead of switching panels: a chart's range,
 * whose a receipt line is. Every option keeps the 44px floor below the expanded tier and steps down
 * beside denser desktop layouts; the selected one is a raised card, so it reads at a glance in light
 * and dark.
 */
export function SegmentedChoice<T extends string>({ value, onChange, options, label, fill = false, className }: SegmentedChoiceProps<T>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'min-w-0 items-center gap-0.5 rounded-full bg-surface-2 p-1',
        fill ? 'grid auto-cols-fr grid-flow-col' : 'inline-flex',
        className,
      )}
    >
      {options.map(option => {
        const active = option.value === value
        return (
          <Button
            key={option.value}
            variant="tertiary"
            size="sm"
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel}
            onClick={() => onChange(option.value)}
            className={cn(
              // Each option is as wide as its label, so a long one keeps the same space around it as
              // a short one. Equal shares of the row squeezed "6 cycles" and left "All" adrift.
              'min-w-11 flex-auto whitespace-nowrap rounded-full px-3 lg:min-h-7',
              active
                ? 'bg-card text-foreground shadow-xs ring-1 ring-border/60 hover:bg-card dark:bg-surface-3 dark:ring-transparent dark:hover:bg-surface-3'
                : 'text-muted-foreground hover:bg-transparent hover:text-foreground',
            )}
          >
            {option.label}
          </Button>
        )
      })}
    </div>
  )
}
