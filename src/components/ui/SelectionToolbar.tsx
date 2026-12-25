import { useEffect, useRef, type ReactNode } from 'react'
import { Checkbox } from './Checkbox'
import { Button } from './Button'

export interface SelectionToolbarProps {
  itemCount: number
  selectedCount: number
  allVisibleSelected: boolean
  someVisibleSelected: boolean
  isSelecting: boolean
  onStartSelection: () => void
  onToggleSelectAll: () => void
  onLeaveSelection: () => void
  /** What the row holds until selection starts, in place of the count: the list's own filters. */
  idle?: ReactNode
  actions?: ReactNode
  disabled?: boolean
  selectionLimit?: number
  itemLabel?: string
  selectedLabel?: string
  testId?: string
  actionsTestId?: string
}

/**
 * Stable bulk-selection shell shared by Vault and Ledger. The action slot grows
 * leftward while Done remains the final child, so entering selection mode never
 * moves the list or the select-page checkbox.
 */
export function SelectionToolbar({
  itemCount,
  selectedCount,
  allVisibleSelected,
  someVisibleSelected,
  isSelecting,
  onStartSelection,
  onToggleSelectAll,
  onLeaveSelection,
  idle,
  actions,
  disabled = false,
  selectionLimit = 100,
  itemLabel = 'items',
  selectedLabel = 'selected',
  testId = 'selection-toolbar',
  actionsTestId,
}: SelectionToolbarProps) {
  const checkboxRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (checkboxRef.current) checkboxRef.current.indeterminate = someVisibleSelected
  }, [someVisibleSelected])

  // Callers cap additions at the limit, so reaching it is the reportable state; exceeding it
  // stays an error only for a caller that does not cap.
  const atLimit = selectedCount >= selectionLimit
  const exceedsLimit = selectedCount > selectionLimit
  const hasSelection = selectedCount > 0
  const showsIdle = Boolean(idle) && !isSelecting

  return (
    <div data-testid={testId} className={`mb-3 grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-full py-1 pr-1 transition-colors ${isSelecting ? 'bg-surface-2 pl-3' : showsIdle ? 'pr-0' : 'pl-1'} ${hasSelection ? 'bg-primary/8' : ''}`}>
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
        {isSelecting && (
          <>
            <label className={`-mx-1.5 inline-flex min-h-11 min-w-0 items-center gap-2 rounded-full px-1.5 py-1 transition sm:min-h-9 ${itemCount > 0 ? 'cursor-pointer hover:bg-surface-3' : 'opacity-60'}`}>
              <Checkbox
                ref={checkboxRef}
                checked={allVisibleSelected}
                onChange={onToggleSelectAll}
                disabled={disabled || itemCount === 0}
                aria-label={allVisibleSelected ? `Clear ${itemLabel} selection on this page` : `Select all ${itemLabel} on this page`}
              />
              <span className="truncate text-label font-medium text-foreground">Select page</span>
            </label>
            <span className="hidden h-5 w-px shrink-0 bg-border sm:block" aria-hidden="true" />
          </>
        )}
        {showsIdle ? idle : <p className={`truncate text-label ${exceedsLimit ? 'text-destructive' : hasSelection ? 'font-medium text-accent-ink' : 'text-muted-foreground'}`} aria-live="polite">
          {hasSelection ? `${selectedCount} ${selectedLabel}${atLimit ? ` · max ${selectionLimit}` : ''}` : `${itemCount} on this page`}
        </p>}
      </div>

      <div data-testid={actionsTestId ?? `${testId}-actions`} className="flex shrink-0 items-center justify-end gap-1.5">
        {!isSelecting ? !(showsIdle && itemCount === 0) && (
          <Button variant="tertiary" size="sm" type="button" disabled={disabled || itemCount === 0} onClick={onStartSelection}>
            Select
          </Button>
        ) : (
          <>
            {actions}
            <Button variant="primary" size="sm" type="button" onClick={onLeaveSelection} aria-label="Leave selection mode" className="shrink-0">
              Done
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
