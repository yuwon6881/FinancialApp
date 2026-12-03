import React from 'react'
import { ChartPie, Plus, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { AnchoredPopover } from '../ui/AnchoredPopover'
import { BottomSheet } from '../ui/BottomSheet'
import { useIsCompact } from '../../lib/breakpoints'
import type { Loan } from '../../types'
import type { RecurringYearProjection } from '../../lib/recurringPayments'
import { StatDistributionBreakdown, type DistributionBreakdownMode } from './StatDistributionBreakdown'
import { PageHeader } from '../ui/PageHeader'
import { panelClass } from '../ui/panelStyles'

interface RecurringPaymentsHeaderProps {
  activeView: 'recurring' | 'loans'
  recurringYear: RecurringYearProjection
  activeCount: number
  totalCount: number
  loanTotalOutstanding?: number | null
  loanTotalAnnual?: number | null
  loanCount?: number
  loans?: Loan[]
  showAddForm: boolean
  hideSensitive: boolean
  formatSensitive: (val: number) => React.ReactNode
  onToggleForm: () => void
  onAddLoan?: () => void
}

/**
 * One stat tile. Both tabs render the same tile so the summary card keeps its shape when the
 * view switches -- the values differ, the type scale and truncation behaviour do not.
 */
const StatTile: React.FC<{
  label: string
  value: React.ReactNode
  tone?: 'figure' | 'count'
  title?: string
  className?: string
}> = ({ label, value, tone = 'figure', title, className = '' }) => (
  // `justify-between` pins the value to the bottom of the row so every tile's figure sits on one
  // line, even when a neighbour's label needs two.
  <div className={`flex h-full min-w-0 flex-col justify-between overflow-hidden ${className}`}>
    <span className="block text-label leading-tight text-muted-foreground">
      {label}
    </span>
    <span
      title={title}
      className={`mt-1 block truncate text-callout text-foreground tabular-nums @xs:text-section @lg:text-title ${tone === 'count' ? 'font-medium' : ''}`}
    >
      {value}
    </span>
  </div>
)

const InteractiveStatTile: React.FC<{
  label: string
  value: React.ReactNode
  tone?: 'figure' | 'count'
  title?: string
  className?: string
  mode: DistributionBreakdownMode
  recurringYear?: RecurringYearProjection
  loans?: Loan[]
  loanTotalOutstanding?: number | null
  loanTotalAnnual?: number | null
  formatSensitive: (val: number) => React.ReactNode
  hideSensitive?: boolean
  isMobile: boolean
}> = ({
  label,
  value,
  tone = 'figure',
  title,
  className = '',
  mode,
  recurringYear,
  loans,
  loanTotalOutstanding,
  loanTotalAnnual,
  formatSensitive,
  hideSensitive,
  isMobile,
}) => {
  const [open, setOpen] = React.useState(false)
  const [pinned, setPinned] = React.useState(false)
  const anchorRef = React.useRef<HTMLButtonElement | null>(null)
  const popoverRef = React.useRef<HTMLDivElement | null>(null)
  const hoverCloseTimer = React.useRef<number | undefined>(undefined)
  const id = React.useId()

  const cancelHoverClose = React.useCallback(() => {
    window.clearTimeout(hoverCloseTimer.current)
  }, [])

  React.useEffect(() => cancelHoverClose, [cancelHoverClose, isMobile])

  const closeBreakdown = React.useCallback(() => {
    cancelHoverClose()
    setPinned(false)
    setOpen(false)
  }, [cancelHoverClose])

  React.useEffect(() => {
    if (isMobile || (!open && !pinned)) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (popoverRef.current?.contains(document.activeElement)) anchorRef.current?.focus()
      closeBreakdown()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [closeBreakdown, isMobile, open, pinned])

  const isInsideBreakdown = (target: EventTarget | null) => target instanceof Node && (
    anchorRef.current?.contains(target) || popoverRef.current?.contains(target)
  )

  const handlePointerLeave = (event: React.PointerEvent) => {
    if (event.pointerType !== 'mouse' || pinned || isInsideBreakdown(event.relatedTarget)) return
    cancelHoverClose()
    // The panel is portalled and separated from the tile by a gap.
    hoverCloseTimer.current = window.setTimeout(() => setOpen(false), 200)
  }

  const handleBlur = (event: React.FocusEvent) => {
    if (!pinned && !isInsideBreakdown(event.relatedTarget)) setOpen(false)
  }

  const sheetTitle = mode === 'recurring-annual'
    ? 'Yearly Bills Distribution'
    : mode === 'loan-owed'
      ? 'Total Still Owed Distribution'
      : 'Yearly Loan Distribution'

  return (
    <div className={`flex h-full min-w-0 flex-col overflow-hidden ${className}`}>
      <Button
        variant="tertiary"
        ref={anchorRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open || pinned}
        aria-controls={(open || pinned) ? id : undefined}
        onClick={() => {
          cancelHoverClose()
          const next = !pinned
          setPinned(next)
          setOpen(next)
        }}
        onPointerEnter={isMobile ? undefined : event => {
          if (event.pointerType !== 'mouse') return
          cancelHoverClose()
          setOpen(true)
        }}
        onPointerLeave={isMobile ? undefined : handlePointerLeave}
        onFocus={isMobile ? undefined : () => {
          cancelHoverClose()
          setOpen(true)
        }}
        onBlur={isMobile ? undefined : handleBlur}
        // The hover surface covers the tile exactly. It used to bleed 4px sideways (`px-1 -mx-1`),
        // which put the truncation edge of a long figure right on the neighbour's divider -- the
        // yearly total and the count beside it read as one run-on number.
        className="group/stat flex h-full min-h-0 w-full flex-col items-start justify-between rounded-control p-0 text-left font-normal cursor-pointer select-none hover:bg-transparent focus-visible:outline-2 focus-visible:outline-ring lg:min-h-0"
      >
        {/* One line, always. The word "Breakdown" used to sit here as a second pill; on a phone it
            wrapped below the label, and because every tile pins its figure to the bottom of the
            row, that extra line stretched the whole grid -- the plain "Monthly Total" beside this
            one grew a gap the height of a word between its label and its number. A chart glyph
            says the same thing inside the label's own line, and the word survives for screen
            readers on the button's accessible name. */}
        <div className="flex min-w-0 items-center gap-1">
          <span className="block whitespace-nowrap text-label leading-tight text-muted-foreground transition-colors group-hover/stat:text-foreground">
            {label}
          </span>
          <ChartPie
            className="size-3.5 shrink-0 text-muted-foreground opacity-70 transition-opacity group-hover/stat:opacity-100"
            aria-hidden="true"
          />
          <span className="sr-only">breakdown</span>
        </div>
        <span
          title={title}
          className={`mt-1 block max-w-full truncate text-callout text-foreground tabular-nums @xs:text-section @lg:text-title ${tone === 'count' ? 'font-medium' : ''}`}
        >
          {value}
        </span>
      </Button>

      {/* Desktop Popover */}
      {!isMobile && (
        <AnchoredPopover
          ref={popoverRef}
          open={open || pinned}
          anchorRef={anchorRef}
          align="left"
          side="bottom"
          role="dialog"
          aria-label={sheetTitle}
          id={id}
          onPointerEnter={cancelHoverClose}
          onPointerLeave={handlePointerLeave}
          onFocus={cancelHoverClose}
          onBlur={handleBlur}
          onDismiss={closeBreakdown}
          className="z-[200] w-120 rounded-overlay border border-border/70 bg-popover p-4 shadow-(--app-shadow-overlay) motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150 lg:w-136"
        >
          <StatDistributionBreakdown
            mode={mode}
            recurringYear={recurringYear}
            loans={loans}
            loanTotalOutstanding={loanTotalOutstanding}
            loanTotalAnnual={loanTotalAnnual}
            formatSensitive={formatSensitive}
            hideSensitive={hideSensitive}
          />
        </AnchoredPopover>
      )}

      {/* Mobile BottomSheet */}
      {isMobile && (
        <BottomSheet
          isOpen={pinned}
          title={sheetTitle}
          onClose={closeBreakdown}
        >
          <div className="p-1">
            <StatDistributionBreakdown
              mode={mode}
              recurringYear={recurringYear}
              loans={loans}
              loanTotalOutstanding={loanTotalOutstanding}
              loanTotalAnnual={loanTotalAnnual}
              formatSensitive={formatSensitive}
              hideSensitive={hideSensitive}
            />
          </div>
        </BottomSheet>
      )}
    </div>
  )
}

// Header section with Stats
export const RecurringPaymentsHeader: React.FC<RecurringPaymentsHeaderProps> = ({
  activeView,
  recurringYear,
  activeCount,
  totalCount,
  loanTotalOutstanding = null,
  loanTotalAnnual = null,
  loanCount = 0,
  loans = [],
  showAddForm,
  hideSensitive,
  formatSensitive,
  onToggleForm,
  onAddLoan,
}) => {
  const isLoansView = activeView === 'loans'
  const isMobile = useIsCompact()

  const renderAddButton = (size?: 'sm') => isLoansView ? (
    <Button variant="primary" size={size} onClick={onAddLoan} disabled={hideSensitive || !onAddLoan} title={hideSensitive ? 'Unhide balances to add a loan' : undefined}>
      <Plus className="size-4" aria-hidden="true" />New loan
    </Button>
  ) : (
    <Button variant="primary" size={size} onClick={onToggleForm} disabled={hideSensitive} title={hideSensitive ? 'Unhide balances to add a subscription' : undefined}>
      {showAddForm ? <X className="size-4" /> : <Plus className="size-4" />}
      {showAddForm ? 'Cancel' : 'New bill'}
    </Button>
  )

  return (
    <div className="w-full">
      <PageHeader
        titleId={isLoansView ? 'loans-heading' : 'recurring-payments-heading'}
        title={isLoansView ? 'Loans' : 'Bills & subscriptions'}
        // A phone carries the add action beside the title, where a compact button fits; a lone
        // full-size button on a row of its own under the title only pushed the totals down.
        titleActions={isMobile ? renderAddButton('sm') : undefined}
        actions={isMobile ? undefined : renderAddButton()}
      >
          {/* Two figures per row until the rail-narrowed page can hold four. At the medium tier a
              four-column row gave each currency figure about a hundred pixels, so neighbouring
              totals ran into the divider between them. */}
          {/* Loans carry three figures, so they take three equal columns rather than leaving the
              fourth column of the bills layout empty. */}
          <div className={`@container mt-5 grid min-w-0 grid-cols-2 gap-x-4 gap-y-4 ${panelClass} px-4 py-4 sm:px-5 lg:gap-y-0 ${isLoansView ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
            {isLoansView ? (
              <>
                <InteractiveStatTile
                  label="Total still owed"
                  value={loanTotalOutstanding == null ? 'Unavailable' : formatSensitive(loanTotalOutstanding)}
                  mode="loan-owed"
                  loans={loans}
                  loanTotalOutstanding={loanTotalOutstanding}
                  formatSensitive={formatSensitive}
                  hideSensitive={hideSensitive}
                  isMobile={isMobile}
                  className="pr-2"
                />
                <InteractiveStatTile
                  label="Annualized payments"
                  value={loanTotalAnnual == null ? 'Unavailable' : formatSensitive(loanTotalAnnual)}
                  mode="loan-annual"
                  loans={loans}
                  loanTotalAnnual={loanTotalAnnual}
                  formatSensitive={formatSensitive}
                  hideSensitive={hideSensitive}
                  isMobile={isMobile}
                  className="border-l border-border/70 pl-2 pr-1 lg:px-2"
                />
                <StatTile
                  label="Loans tracked"
                  value={loanCount}
                  tone="count"
                  className="col-span-2 border-t border-border/70 pt-3 lg:col-span-1 lg:border-t-0 lg:border-l lg:pl-2 lg:pt-0"
                />
              </>
            ) : (
              <>
                <StatTile label="Monthly average" value={formatSensitive(recurringYear.total / 12)} className="pr-2" />
                <InteractiveStatTile
                  label="Yearly total"
                  value={formatSensitive(recurringYear.total)}
                  mode="recurring-annual"
                  recurringYear={recurringYear}
                  formatSensitive={formatSensitive}
                  hideSensitive={hideSensitive}
                  isMobile={isMobile}
                  className="border-l border-border/70 pl-2 pr-1 lg:px-2"
                />
                <StatTile
                  label="Daily average"
                  value={formatSensitive(recurringYear.total / recurringYear.days)}
                  className="border-t border-border/70 pr-2 pt-3 lg:border-t-0 lg:border-l lg:px-2 lg:pt-0"
                />
                <StatTile
                  label="Active bills"
                  value={`${activeCount} / ${totalCount}`}
                  tone="count"
                  className="border-l border-t border-border/70 pl-2 pt-3 lg:border-t-0 lg:px-2 lg:pt-0"
                />
              </>
            )}
          </div>
      </PageHeader>
    </div>
  )
}
