import React, { useRef } from 'react'
import { Layers, Search, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { Input } from '../ui/Input'
import { SearchResultRow } from './SearchResultRow'
import { useGlobalSearch } from './useGlobalSearch'
import type { SearchResult, SearchSourceData } from '../../lib/search/searchSources'

export interface GlobalSearchProps {
  isOpen: boolean
  onClose: () => void
  data: SearchSourceData
  onOpenResult: (result: SearchResult) => void
  onSearchAllCycles: (query: string) => void
  /** Formats an amount, already masked when sensitive mode is on. Returns a plain string. */
  formatAmount: (amount: number) => string
  /**
   * True while amounts are masked. Amounts still render (as the mask, like every other surface)
   * but stop being matchable, so a query cannot confirm a figure the mask is withholding.
   */
  maskAmounts: boolean
  /** The lazy loan list is being fetched because search was opened before the Loans tab. */
  isLoadingLoans?: boolean
  /**
   * The loan fetch failed. Without this the Loans group is simply absent, which reads exactly
   * like "no loans matched" — a confidently wrong answer to a question search never asked.
   */
  didLoansFailToLoad?: boolean
  onRetryLoans?: () => void
}

export function GlobalSearch({
  isOpen,
  onClose,
  data,
  onOpenResult,
  onSearchAllCycles,
  formatAmount,
  maskAmounts,
  isLoadingLoans = false,
  didLoansFailToLoad = false,
  onRetryLoans,
}: GlobalSearchProps) {
  // Destructured rather than kept as one `search` object: the hook returns element refs beside
  // its render values, so reading them off one `search` object made `react-hooks/refs` treat
  // every `search.results` read as a ref access during render.
  const {
    query,
    updateQuery,
    results,
    groups,
    totalMatched,
    activeIndex,
    setActiveIndex,
    selectableCount,
    canSearchAllCycles,
    allCyclesIndex,
    trimmedQuery,
    inputRef,
    listRef,
    panelRef,
    handleKeyDown,
    openIndex,
    close,
    optionId,
    indexOfResult,
  } = useGlobalSearch({
    isOpen,
    data,
    includeAmounts: !maskAmounts,
    onClose,
    onOpenResult,
    onSearchAllCycles,
  })

  const backdropMouseDownRef = useRef(false)

  if (!isOpen) return null

  const hasQuery = trimmedQuery.length > 0
  const isAllCyclesActive = activeIndex === allCyclesIndex

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-(--app-scrim) p-3 pt-12 backdrop-blur-[2px] sm:pt-24 animate-in fade-in duration-150"
      onMouseDown={(e: React.MouseEvent) => {
        backdropMouseDownRef.current = e.target === e.currentTarget
      }}
      onClick={(e: React.MouseEvent) => {
        if (e.target === e.currentTarget && backdropMouseDownRef.current) {
          close()
        }
        backdropMouseDownRef.current = false
      }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        onClick={event => event.stopPropagation()}
        // Capped against --app-vvh, not vh: vh does not shrink for the on-screen keyboard, and
        // this panel is opened by typing, so the keyboard is always up on a phone.
        // Wider from the expanded tier up: a 36rem palette on a desktop screen left a result row
        // mostly empty space between its description and its amount, and the surrounding page was
        // three times the width of the panel searching it.
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-panel border border-border/70 bg-popover shadow-(--app-shadow-overlay) max-h-[min(80vh,calc(var(--app-vvh,100dvh)-6rem))] animate-in fade-in zoom-in-[0.98] slide-in-from-top-2 duration-200 lg:max-w-2xl"
      >
        {/* The field spans the whole header with the magnifier inside it, rather than a borderless
            input beside a free-standing icon: the gutter the icon kept read as dead space on a
            phone, and Night's field well showed through as a box inside the row. */}
        <div className="border-b border-border/60 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute z-10 left-4 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              ref={inputRef}
              type="text"
              role="combobox"
              value={query}
              onChange={event => updateQuery(event.target.value)}
              placeholder="Search everything…"
              // Named for what it is, not for what the trigger does: the header control keeps
              // "Search your records", and two controls answering to one name is a maze.
              aria-label="Search query"
              aria-expanded
              aria-autocomplete="list"
              aria-controls="global-search-results"
              aria-activedescendant={selectableCount > 0 ? optionId(activeIndex) : undefined}
              controlSize="lg"
              className={hasQuery ? 'pl-11 pr-12' : 'pl-11'}
            />
            {hasQuery && (
              <IconButton
                onClick={() => {
                  updateQuery('')
                  inputRef.current?.focus()
                }}
                label="Clear search"
                className="absolute right-1.5 top-1/2 size-9 -translate-y-1/2 text-muted-foreground hover:text-foreground lg:size-9"
              >
                <X className="size-3.5" />
              </IconButton>
            )}
          </div>
        </div>

        <div
          ref={listRef}
          id="global-search-results"
          role="listbox"
          aria-label="Search results"
          className="flex-1 overflow-y-auto overscroll-contain p-2"
        >
          {!hasQuery ? (
            <p className="px-3 py-8 text-center text-caption text-muted-foreground">
              {isLoadingLoans
                ? 'Loading loan records…'
                : 'Start typing to find a transaction, draft, account, bill, loan, commitment, reward, page or setting.'}
            </p>
          ) : (
            <>
              {groups.map(group => (
                <div key={group.kind} className="mb-1 last:mb-0">
                  <p className="px-3 pb-1.5 pt-3 text-caption font-medium text-subtle-foreground">
                    {group.label}
                  </p>
                  <div className="space-y-1">
                    {group.results.map(result => {
                      const index = indexOfResult(result)
                      return (
                        <SearchResultRow
                          key={result.id}
                          result={result}
                          id={optionId(index)}
                          isActive={index === activeIndex}
                          amountText={typeof result.amount === 'number' ? formatAmount(result.amount) : null}
                          maskAmounts={maskAmounts}
                          onActivate={() => openIndex(index)}
                          onHover={() => setActiveIndex(index)}
                        />
                      )
                    })}
                  </div>
                  {group.totalMatched > group.results.length && (
                    // Says what the per-kind cap dropped. Deliberately not a selectable option:
                    // it is a fact about the list, and arrowing onto it would give Enter nothing
                    // to open.
                    <p className="px-3 pt-1 text-caption text-muted-foreground">
                      +{group.totalMatched - group.results.length} more
                    </p>
                  )}
                </div>
              ))}

              {results.length === 0 && (
                <p className="px-3 pb-1 pt-6 text-center text-caption text-muted-foreground">
                  {isLoadingLoans ? 'Loading loan records…' : <>No results match “{trimmedQuery}”.</>}
                </p>
              )}

              {didLoansFailToLoad && (
                <p className="mx-3 mt-2 flex items-center justify-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-caption text-amber-500">
                  <span>Your loans could not be loaded, so none were searched.</span>
                  {onRetryLoans && (
                    <Button variant="tertiary" onClick={() => {
                      inputRef.current?.focus()
                      onRetryLoans()
                    }} className="font-semibold underline underline-offset-2 cursor-pointer">
                      Try again
                    </Button>
                  )}
                </p>
              )}

              {/* The handoff is always offered, found or not: only the loaded cycle was searched,
                  so "no matches" here is never proof the record does not exist. */}
              {canSearchAllCycles && (
                <Button
                  variant="tertiary"
                  id={optionId(allCyclesIndex)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={isAllCyclesActive}
                  data-active={isAllCyclesActive}
                  onClick={() => openIndex(allCyclesIndex)}
                  onMouseMove={() => setActiveIndex(allCyclesIndex)}
                  className={`mt-2 flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 justify-start text-left cursor-pointer transition-colors duration-100 ${
                    isAllCyclesActive ? 'bg-muted/80 hover:bg-muted/80 border-border/60 shadow-xs' : 'border-border/40 hover:bg-muted/40'
                  }`}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-2/70 text-muted-foreground">
                    <Layers className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-semibold text-foreground">
                      Search every cycle for “{trimmedQuery}”
                    </span>
                    <span className="block truncate text-caption text-muted-foreground">
                      Opens the Ledger across all cycles
                    </span>
                  </span>
                </Button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5 text-caption text-muted-foreground select-none">
          {/* Keyboard hints only where there is a keyboard to use them. */}
          <span className="hidden items-center gap-3 sm:flex">
            <span><kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-medium">↑↓</kbd> Move</span>
            <span><kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-medium">↵</kbd> Open</span>
            <span><kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-medium">esc</kbd> Close</span>
          </span>
          <span aria-live="polite" aria-atomic="true" className="ml-auto font-semibold text-foreground/75">
            {isLoadingLoans
              ? 'Loading loans…'
              : hasQuery
                // The true match count, not the rendered one: the per-kind cap used to make
                // twenty matches report themselves as six.
                ? `${totalMatched} found`
                : 'Search'}
          </span>
        </div>
      </div>
    </div>
  )
}
