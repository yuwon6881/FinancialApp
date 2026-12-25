import { useRef, useState } from 'react'
import { Check, ChevronDown, ListFilter, X } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { useIsCompact } from '../../../lib/breakpoints'
import { CustomSelect } from '../../ui/CustomSelect'
import { Button } from '../../ui/Button'
import { AnchoredPopover } from '../../ui/AnchoredPopover'
import { BottomSheet } from '../../ui/BottomSheet'
import { DOCUMENT_SORT_OPTIONS, type DocumentSort } from '../../../lib/documentOrdering'

export interface ReliefFilterOption {
  id: string
  name: string
  /** Documents filed under it in the listed tax year; omitted when the list spans every year. */
  count?: number
}

function selectedReliefOptions(options: ReliefFilterOption[], ids: string[]): ReliefFilterOption[] {
  return ids.map(id => options.find(option => option.id === id)).filter((option): option is ReliefFilterOption => Boolean(option))
}

interface DocumentFilterBarProps {
  sortOrder: DocumentSort
  setSortOrder: (sort: DocumentSort) => void
  /** Every relief category the documents can be narrowed to. */
  reliefOptions?: ReliefFilterOption[]
  /** The ids currently narrowing the list; several are OR'd. */
  selectedReliefIds?: string[]
  onToggleReliefCategory: (categoryId: string) => void
  onClearAllReliefCategories: () => void
}

/**
 * What narrows and orders the document list: a Relief filter that says what it does, and the sort.
 * It shares one row with Select, directly above the documents; `ActiveReliefFilters` repeats what is
 * filtering beneath that row, so what is hiding documents is always on screen next to them.
 */
export function DocumentFilterBar({
  sortOrder,
  setSortOrder,
  reliefOptions = [],
  selectedReliefIds = [],
  onToggleReliefCategory,
  onClearAllReliefCategories,
}: DocumentFilterBarProps) {
  const isCompact = useIsCompact()
  const [isReliefOpen, setIsReliefOpen] = useState(false)
  const reliefButtonRef = useRef<HTMLButtonElement>(null)
  const activeCount = selectedReliefOptions(reliefOptions, selectedReliefIds).length

  const closeRelief = (restoreFocus: boolean) => {
    setIsReliefOpen(false)
    if (restoreFocus) reliefButtonRef.current?.focus()
  }

  const reliefList = (
    <ul aria-label="Relief categories" className="space-y-0.5">
      {reliefOptions.map(option => {
        const selected = selectedReliefIds.includes(option.id)
        return (
          <li key={option.id}>
            <Button
              variant="tertiary"
              type="button"
              aria-pressed={selected}
              onClick={() => onToggleReliefCategory(option.id)}
              className="min-h-11 w-full justify-start gap-3 rounded-control px-3 text-left font-normal lg:min-h-10"
            >
              <span className={cn(
                'grid size-5 shrink-0 place-items-center rounded-md border transition-colors',
                selected ? 'border-transparent bg-foreground text-background' : 'border-border',
              )}>
                {selected && <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />}
              </span>
              <span className={cn('min-w-0 flex-1 truncate text-body', selected && 'font-medium')}>{option.name}</span>
              {option.count !== undefined && (
                <span className="shrink-0 text-caption text-muted-foreground tabular-nums">{option.count}</span>
              )}
            </Button>
          </li>
        )
      })}
    </ul>
  )

  const clearAction = activeCount > 0 && (
    <Button variant="tertiary" size="sm" type="button" onClick={onClearAllReliefCategories} className="shrink-0 whitespace-nowrap text-accent-ink">
      Clear
    </Button>
  )

  return (
    <div data-testid="document-filter-bar" className="@container min-w-0 flex-1">
      <div className="flex min-w-0 items-center gap-2">
        {reliefOptions.length > 0 && (
          <Button
            ref={reliefButtonRef}
            variant="secondary"
            size="sm"
            type="button"
            aria-haspopup="dialog"
            aria-expanded={isReliefOpen}
            aria-label={activeCount > 0
              ? `Filter documents by relief, ${activeCount} selected`
              : 'Filter documents by relief'}
            onClick={() => setIsReliefOpen(open => !open)}
            onKeyDown={event => {
              if (event.key === 'Escape' && isReliefOpen) {
                event.preventDefault()
                closeRelief(true)
              }
            }}
            className={cn(
              'shrink-0 whitespace-nowrap gap-1.5 px-3.5',
              activeCount > 0 && 'border-primary/40 bg-primary/8 text-accent-ink hover:bg-primary/12 dark:bg-primary/12',
            )}
          >
            <ListFilter className="size-4 shrink-0" aria-hidden="true" />
            <span className="hidden @3xs:inline">Relief</span>
            {activeCount > 0 && (
              <span className="grid min-w-5 place-items-center rounded-full bg-primary px-1.5 text-caption font-semibold text-primary-foreground tabular-nums">
                {activeCount}
              </span>
            )}
            <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', isReliefOpen && 'rotate-180')} aria-hidden="true" />
          </Button>
        )}
        <CustomSelect
          value={sortOrder}
          onChange={value => setSortOrder(value as DocumentSort)}
          options={DOCUMENT_SORT_OPTIONS.map(option => isCompact ? option : ({ ...option, label: `Sort: ${option.label}` }))}
          ariaLabel="Sort vault documents"
          className="min-w-0 max-w-48 flex-1"
        />
      </div>

      {/* A popover beside the button where there is room, a sheet on a phone -- the ledger's filter
          does the same. Each tick applies at once; there is nothing to confirm. */}
      <AnchoredPopover
        open={isReliefOpen && !isCompact}
        anchorRef={reliefButtonRef}
        align="right"
        side="bottom"
        minWidth={260}
        onDismiss={() => setIsReliefOpen(false)}
        role="dialog"
        aria-label="Filter documents by relief"
        onKeyDown={event => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeRelief(true)
          }
        }}
        className="z-[200] flex w-72 flex-col overflow-hidden rounded-overlay border border-border/70 bg-popover p-2 shadow-(--app-shadow-overlay)"
      >
        <div className="flex min-h-10 items-center justify-between gap-2 px-2 pb-1">
          <span className="text-label font-semibold text-foreground">Relief</span>
          {clearAction}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">{reliefList}</div>
      </AnchoredPopover>

      {isCompact && (
        <BottomSheet
          isOpen={isReliefOpen}
          title="Filter by relief"
          onClose={() => setIsReliefOpen(false)}
          headerActions={clearAction || undefined}
          footer={(
            <Button variant="primary" type="button" onClick={() => closeRelief(false)} className="w-full">
              Done
            </Button>
          )}
        >
          {reliefList}
        </BottomSheet>
      )}
    </div>
  )
}

interface ActiveReliefFiltersProps {
  reliefOptions: ReliefFilterOption[]
  selectedReliefIds: string[]
  onClearReliefCategory: (categoryId: string) => void
  onClearAllReliefCategories: () => void
}

/** The reliefs narrowing the list, each removable where it is named. */
export function ActiveReliefFilters({ reliefOptions, selectedReliefIds, onClearReliefCategory, onClearAllReliefCategories }: ActiveReliefFiltersProps) {
  const selected = selectedReliefOptions(reliefOptions, selectedReliefIds)
  if (selected.length === 0) return null
  return (
    <div className="mb-3 flex flex-wrap items-center gap-1.5" aria-label="Active relief filters" role="group">
      {selected.map(option => (
        <Button
          key={option.id}
          variant="tertiary"
          size="sm"
          type="button"
          onClick={() => onClearReliefCategory(option.id)}
          aria-label={`Clear ${option.name} relief filter`}
          className="max-w-full gap-1 border border-primary/30 bg-primary/8 pl-3.5 pr-2.5 font-medium text-accent-ink hover:bg-primary/14 dark:bg-primary/12"
        >
          <span className="truncate">{option.name}</span>
          <X className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      ))}
      {selected.length > 1 && (
        <Button
          variant="tertiary"
          size="sm"
          type="button"
          onClick={onClearAllReliefCategories}
          className="shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground"
        >
          Clear all
        </Button>
      )}
    </div>
  )
}
