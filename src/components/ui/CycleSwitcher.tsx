import type { RefObject } from 'react'
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { Button } from './Button'
import { IconButton } from './IconButton'
import { CustomSelect } from './CustomSelect'
import { getCycleLabelForDropdown } from '../../lib/cycleLabels'
import { MONTH_NAMES } from '../../lib/cycle'
import { cn } from '../../lib/utils'
import { useCycleSlide } from './useCycleSlide'
import { useCycleSwipe } from './useCycleSwipe'

export interface CycleSwitcherProps {
  selectedMonth: string
  selectedYear: number
  availableYears: number[]
  cycleDay: number
  onSelectPeriod: (month: string, year: number) => void
  /** The cycle today falls in, so the switcher can offer the way back to it. */
  currentCycleMonth: string
  currentCycleYear: number
  /** 'year' is for a scope pinned to a whole year, where a single cycle means nothing. */
  periodMode?: 'month-year' | 'year'
  /** Names the surface these cycles belong to, for the selects' accessible names. */
  surfaceLabel: string
  disabled?: boolean
  /**
   * Why the picker cannot be used right now. Shown in place of the "back to current cycle" action,
   * so a scope that spans every cycle disables the picker rather than unmounting it -- removing it
   * moved the whole page up by the switcher's height on every toggle.
   */
  unavailableReason?: string
  /** The page these cycles belong to, which slides the way the cycle moved. */
  pageRef?: RefObject<HTMLElement | null>
  className?: string
}

/**
 * The one cycle picker for every cycle-dependent page: a compact pill with step arrows either side
 * of the cycle and year, so moving one cycle back is a single tap and jumping further is a pick.
 * Swiping it by touch moves one cycle too.
 */
// The step arrows, hidden on a phone pill narrower than 19rem -- a 320px phone, or large text -- so
// the cycle range itself stays readable. Both pickers still reach every cycle without them.
const STEP_CLASS = 'shrink-0 text-muted-foreground max-sm:hidden max-sm:@[19rem]:inline-flex'

export function CycleSwitcher({
  selectedMonth,
  selectedYear,
  availableYears,
  cycleDay,
  onSelectPeriod,
  currentCycleMonth,
  currentCycleYear,
  periodMode = 'month-year',
  surfaceLabel,
  disabled = false,
  unavailableReason,
  pageRef,
  className,
}: CycleSwitcherProps) {
  const isDisabled = disabled || Boolean(unavailableReason)
  const isCurrentCycle = selectedMonth === currentCycleMonth && selectedYear === currentCycleYear
  const years = availableYears.length > 0 ? availableYears : [selectedYear]
  const minYear = Math.min(...years)
  const maxYear = Math.max(...years, currentCycleYear)

  const step = (direction: -1 | 1) => {
    if (periodMode === 'year') {
      const nextYear = selectedYear + direction
      if (nextYear >= minYear && nextYear <= maxYear) onSelectPeriod(selectedMonth, nextYear)
      return
    }
    const index = MONTH_NAMES.indexOf(selectedMonth) + direction
    const nextYear = selectedYear + (index < 0 ? -1 : index > 11 ? 1 : 0)
    const nextMonth = MONTH_NAMES[(index + 12) % 12]
    if (nextYear >= minYear && nextYear <= maxYear) onSelectPeriod(nextMonth, nextYear)
  }
  const atStart = periodMode === 'year'
    ? selectedYear <= minYear
    : selectedYear <= minYear && selectedMonth === MONTH_NAMES[0]
  const atEnd = periodMode === 'year'
    ? selectedYear >= maxYear
    : selectedYear >= maxYear && selectedMonth === MONTH_NAMES[11]
  const swipe = useCycleSwipe<HTMLDivElement>({ disabled: isDisabled, atStart, atEnd, onStep: step })
  useCycleSlide(pageRef, selectedMonth, selectedYear)

  return (
    <div className={cn('relative z-40 flex min-w-0 flex-wrap items-center gap-2', className)}>
      {/* Full width on a phone: the month picker is the flexible part, and inside a shrink-wrapped
          pill "flex-1" resolved to nothing, leaving only the year. On a phone the pill is also a
          size container, so a narrow one drops the step arrows rather than truncate the range. */}
      <div
        {...swipe}
        className="flex w-full min-w-0 max-w-full touch-pan-y items-center gap-0.5 rounded-full border border-border/70 bg-card p-1 max-sm:@container sm:w-auto"
      >
        <IconButton
          label={periodMode === 'year' ? 'Previous year' : 'Previous cycle'}
          onClick={() => step(-1)}
          disabled={isDisabled || atStart}
          className={STEP_CLASS}
        >
          <ChevronLeft className="size-4" />
        </IconButton>
        {periodMode === 'month-year' && (
          <CustomSelect
            variant="ghost"
            ariaLabel={`${surfaceLabel} cycle`}
            value={selectedMonth}
            onChange={month => onSelectPeriod(String(month), selectedYear)}
            options={MONTH_NAMES.map(month => ({
              value: month,
              label: getCycleLabelForDropdown(month, selectedYear, cycleDay),
            }))}
            disabled={isDisabled}
            className="w-0 min-w-0 flex-1 sm:w-48 sm:flex-initial"
          />
        )}
        <CustomSelect
          variant="ghost"
          ariaLabel={`${surfaceLabel} cycle year`}
          value={selectedYear}
          onChange={year => onSelectPeriod(selectedMonth, Number(year))}
          options={years.map(year => ({ value: year, label: String(year) }))}
          disabled={isDisabled}
          // Content-sized on a phone: four digits need far less than the fixed width, and the month
          // range beside it needs every pixel to show in full.
          className={periodMode === 'month-year' ? 'shrink-0 sm:w-24' : 'w-28 shrink-0'}
          align="right"
        />
        <IconButton
          label={periodMode === 'year' ? 'Next year' : 'Next cycle'}
          onClick={() => step(1)}
          disabled={isDisabled || atEnd}
          className={STEP_CLASS}
        >
          <ChevronRight className="size-4" />
        </IconButton>
      </div>

      {unavailableReason ? (
        <p className="min-w-0 text-caption text-muted-foreground">{unavailableReason}</p>
      ) : !isCurrentCycle && (
        <Button
          variant="secondary"
          size="sm"
          type="button"
          onClick={() => onSelectPeriod(currentCycleMonth, currentCycleYear)}
          disabled={isDisabled}
          aria-label="Back to current cycle"
          title={`Back to ${getCycleLabelForDropdown(currentCycleMonth, currentCycleYear, cycleDay)}`}
          className="shrink-0"
        >
          <RotateCcw className="size-3.5" aria-hidden />
          <span className="whitespace-nowrap">Current cycle</span>
        </Button>
      )}
    </div>
  )
}
