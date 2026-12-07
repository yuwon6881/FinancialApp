import { forwardRef, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button, type ButtonProps } from './Button'
import { HorizontalRail } from './HorizontalRail'

export interface FilterChipProps extends Omit<ButtonProps, 'variant' | 'size' | 'aria-pressed'> {
  selected: boolean
  /** Identity colour for the leading dot (e.g. a category's dot class). Never the selection signal. */
  dotClassName?: string
  /** Trailing quiet tag such as "Closed"; stays readable on both states. */
  tag?: ReactNode
}

/**
 * The one multi-select filter chip. Selection is carried by the fill alone -- a solid brand pill --
 * so there is no trailing tick to widen the chip and shift its neighbours on every toggle. Category
 * identity stays in the leading dot, which keeps its own colour in both states.
 */
export const FilterChip = forwardRef<HTMLButtonElement, FilterChipProps>(
  ({ selected, dotClassName, tag, className, children, ...props }, ref) => (
    <Button
      ref={ref}
      variant="tertiary"
      size="sm"
      aria-pressed={selected}
      className={cn(
        'max-w-60 shrink-0 justify-start whitespace-nowrap border px-3.5 text-label',
        selected
          ? 'border-primary bg-primary font-semibold text-primary-foreground hover:bg-primary/90'
          : 'border-border/80 bg-transparent font-medium text-muted-foreground hover:border-border hover:bg-surface-2 hover:text-foreground',
        className,
      )}
      {...props}
    >
      {dotClassName && (
        <span
          aria-hidden="true"
          className={cn('size-2 shrink-0 rounded-full', dotClassName)}
        />
      )}
      <span className="min-w-0 truncate">{children}</span>
      {tag && (
        <span
          className={cn(
            'shrink-0 rounded-full px-1.5 text-caption font-medium',
            selected ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-surface-2 text-muted-foreground',
          )}
        >
          {tag}
        </span>
      )}
    </Button>
  ),
)
FilterChip.displayName = 'FilterChip'

/**
 * A fixed, short set of chips (the ledger buckets, say). It never grows with the user's data, so it
 * wraps onto a second line on a narrow screen rather than hiding a choice off the edge.
 */
export function ChipGroup({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('flex min-w-0 flex-wrap gap-1.5', className)}>
      {children}
    </div>
  )
}

const ROW_CLASSES = ['', 'grid-rows-1', 'grid-rows-2', 'grid-rows-3'] as const

/**
 * How many rows a chip rail needs: a short list stays one line, a long one stacks into up to three
 * rows that scroll sideways together, so even fifty chips cost a fixed, small height.
 */
function chipRailRows(count: number, maxRows: 1 | 2 | 3 = 3): 1 | 2 | 3 {
  const rows = count <= 4 ? 1 : count <= 10 ? 2 : 3
  return Math.min(rows, maxRows) as 1 | 2 | 3
}

interface ChipRailProps {
  /** Group name for assistive tech, e.g. "Essentials accounts". */
  label: string
  children: ReactNode
  /** Chip count; with `maxRows` above 1 it decides how many rows the rail stacks. */
  count?: number
  maxRows?: 1 | 2 | 3
  className?: string
}

/**
 * A user-grown list of filter chips. It never wraps into a tall block or nests a vertical scroller:
 * it holds a fixed height and scrolls sideways (wheel, trackpad, or swipe), fading the edge that
 * has more chips behind it.
 */
export function ChipRail({ label, children, count = 0, maxRows = 1, className }: ChipRailProps) {
  const rows = maxRows === 1 ? 1 : chipRailRows(count, maxRows)
  return (
    <HorizontalRail
      label={label}
      fadeEdges
      className={cn(
        // The inset is paint room for the chips' focus outline; the negative margin keeps the first
        // chip aligned with the section label above it.
        '-m-1 w-[calc(100%+0.5rem)] gap-1.5 p-1 scroll-px-1',
        rows > 1 && cn('grid auto-cols-max grid-flow-col', ROW_CLASSES[rows]),
        className,
      )}
    >
      {children}
    </HorizontalRail>
  )
}
