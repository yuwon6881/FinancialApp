import React, { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, m, useIsPresent, useReducedMotion } from 'framer-motion'
import { ChevronDown, Layers, X } from 'lucide-react'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { EASE_FLUID } from '../../lib/animations'
import { MORE_RESULTS_STEP, type CycleLabels, type SearchGroup } from '../../lib/search/searchRecords'
import type { SearchResult, SearchSourceData } from '../../lib/search/searchSources'
import { SearchResultRow } from './SearchResultRow'
import { SearchField, SearchFooter } from './SearchShellParts'
import { searchOptionId, searchPanelClass, searchRowClass, searchScrimClass } from './searchShellStyles'
import { useGlobalSearch } from './useGlobalSearch'

export interface GlobalSearchProps {
  isOpen: boolean
  /** Told whether focus should go back to what opened search, or on to where a result leads. */
  onClose: (shouldReturnFocus?: boolean) => void
  data: SearchSourceData
  /** What the cycles the transactions come from are called. */
  cycles?: CycleLabels
  /** Empty in sensitive mode, when an earlier query could give away what is hidden. */
  recentSearches: readonly string[]
  onQueryUsed: (query: string) => void
  onOpenResult: (result: SearchResult) => void
  onSearchAllCycles: (query: string) => void
  /** Formats an amount, already masked when sensitive mode is on. Returns a plain string. */
  formatAmount: (amount: number) => string
  /**
   * True while amounts are masked. Amounts still render (as the mask, like every other surface)
   * but stop being matchable, so a query cannot confirm a figure the mask is withholding.
   */
  maskAmounts: boolean
  /** Records still on their way because search was opened before the page that loads them. */
  loadingSources: readonly string[]
  /**
   * Records that could not be fetched. Without this their group is simply absent, which reads
   * exactly like "none matched" — a confidently wrong answer to a question search never asked.
   */
  failedSources: readonly string[]
  onRetrySources: () => void
  /** What was typed before this module arrived. */
  initialQuery: string
  /** The shell already faded in where this stands, so it must not do so again. */
  isReplacingShell: boolean
  /** Whether nothing has opened over search, which would then have the keys. */
  isNewestModal: () => boolean
  /** Called before search takes focus. */
  onShown: () => void
}

const inWords = (names: readonly string[]): string =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export function GlobalSearch(props: GlobalSearchProps) {
  const { isOpen } = props
  // A new search each time it opens. Opened again while still fading out, it would otherwise come
  // back with the last query in it.
  const [opening, setOpening] = useState({ isOpen, count: 0 })
  if (opening.isOpen !== isOpen) setOpening({ isOpen, count: opening.count + (isOpen ? 1 : 0) })

  return createPortal(
    <AnimatePresence>
      {isOpen && <SearchDialog key={opening.count} {...props} />}
    </AnimatePresence>,
    document.body,
  )
}

function SearchDialog({
  onClose, data, cycles, recentSearches, onQueryUsed, onOpenResult, onSearchAllCycles, formatAmount, maskAmounts,
  loadingSources, failedSources, onRetrySources, initialQuery, isReplacingShell, isNewestModal, onShown,
}: GlobalSearchProps) {
  const isPresent = useIsPresent()
  const reduceMotion = useReducedMotion()
  const [startsInPlace] = useState(isReplacingShell)
  const {
    query, updateQuery, clearQuery, listedText, hasListedQuery, outcome, groups, rowCount, activeIndex,
    openIndex, pickIndex, inputRef, scrollRef, panelRef,
  } = useGlobalSearch({
    data, cycles, recentSearches, initialQuery, includeAmounts: !maskAmounts, isListening: isPresent, isNewestModal,
    onShown, onClose, onOpenResult, onSearchAllCycles, onQueryUsed,
  })
  const backdropMouseDownRef = useRef(false)

  const startIndexes = groups.reduce<number[]>((starts, _, position) => {
    const previous = groups[position - 1]
    const length = previous ? previous.results.length + Number(previous.totalMatched > previous.results.length) : 0
    return [...starts, (starts.at(-1) ?? 0) + length]
  }, [])
  const allCyclesIndex = hasListedQuery ? rowCount - 1 : -1
  const isLoading = loadingSources.length > 0

  return (
    <m.div
      className={searchScrimClass}
      initial={reduceMotion || startsInPlace ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduceMotion ? undefined : { opacity: 0 }}
      transition={{ duration: isPresent ? 0.15 : 0.12 }}
      onMouseDown={(event: React.MouseEvent) => {
        backdropMouseDownRef.current = event.target === event.currentTarget
      }}
      onClick={(event: React.MouseEvent) => {
        // On its way out the scrim only stops the second click of a double click reaching the page.
        if (isPresent && event.target === event.currentTarget && backdropMouseDownRef.current) onClose()
        backdropMouseDownRef.current = false
      }}
    >
      <m.div
        ref={panelRef}
        role="dialog"
        aria-modal={isPresent || undefined}
        aria-label="Search"
        inert={!isPresent}
        className={searchPanelClass}
        initial={reduceMotion || startsInPlace ? false : { opacity: 0, scale: 0.98, y: -8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={reduceMotion ? undefined : { opacity: 0, scale: 0.985, y: -4 }}
        transition={isPresent ? { duration: 0.18, ease: EASE_FLUID } : { duration: 0.12, ease: 'easeOut' }}
        onMouseDown={(event: React.MouseEvent) => {
          // Keeps the field focused whatever in the panel is pressed: the next key belongs to it.
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
        }}
      >
        <SearchField
          ref={inputRef}
          value={query}
          onChange={event => updateQuery(event.target.value)}
          aria-expanded={rowCount > 0}
          aria-controls={rowCount > 0 ? 'global-search-results' : undefined}
          aria-activedescendant={activeIndex >= 0 ? searchOptionId(activeIndex) : undefined}
          className={query ? 'pr-12' : undefined}
        >
          {query && (
            <IconButton
              onClick={clearQuery}
              label="Clear search"
              className="absolute right-1.5 top-1/2 size-9 -translate-y-1/2 text-muted-foreground hover:text-foreground lg:size-9"
            >
              <X className="size-3.5" />
            </IconButton>
          )}
        </SearchField>

        <div ref={scrollRef} className="flex-1 overflow-y-auto overscroll-contain p-2">
          {hasListedQuery && groups.length === 0 && (
            <p className="px-3 pb-3 pt-6 text-center text-caption text-muted-foreground">
              {isLoading ? `Still loading your ${inWords(loadingSources)}…` : <>No results match “{listedText}”.</>}
            </p>
          )}

          {rowCount > 0 && (
            <div id="global-search-results" role="listbox" aria-label="Search results">
              {groups.map((group, position) => (
                <SearchGroupRows
                  key={group.id}
                  group={group}
                  startIndex={startIndexes[position]}
                  activeIndex={activeIndex}
                  outcome={outcome}
                  formatAmount={formatAmount}
                  maskAmounts={maskAmounts}
                  onActivate={openIndex}
                  onHover={pickIndex}
                />
              ))}
              {hasListedQuery && (
                <PlainRow
                  index={allCyclesIndex}
                  isActive={activeIndex === allCyclesIndex}
                  icon={<Layers className="size-4" aria-hidden />}
                  title={`Search every cycle for “${listedText}”`}
                  detail="Opens the Ledger across all cycles"
                  onActivate={openIndex}
                  onHover={pickIndex}
                />
              )}
            </div>
          )}

          {failedSources.length > 0 && (
            <p className="mx-3 mb-1 mt-2 flex flex-wrap items-center justify-center gap-x-2 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-caption text-amber-700 dark:text-amber-300">
              <span>Your {inWords(failedSources)} could not be loaded, so none were searched.</span>
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => {
                  inputRef.current?.focus()
                  onRetrySources()
                }}
                className="min-h-0 px-1 py-0 text-caption font-semibold underline underline-offset-2 lg:min-h-0"
              >
                Try again
              </Button>
            </p>
          )}
        </div>

        <SearchFooter status={isLoading
          ? `${capitalized(inWords(loadingSources))} loading…`
          // The true match count, not the rendered one: the per-group cap used to make twenty
          // matches report themselves as six.
          : hasListedQuery ? `${outcome.totalMatched} found` : 'Search'} />
      </m.div>
    </m.div>
  )
}

interface PlainRowProps {
  index: number
  isActive: boolean
  icon: React.ReactNode
  title: string
  detail?: string
  onActivate: (index: number) => void
  onHover: (index: number) => void
}

/** A row that leads somewhere without being a result. */
function PlainRow({ index, isActive, icon, title, detail, onActivate, onHover }: PlainRowProps) {
  return (
    <Button
      variant="tertiary"
      id={searchOptionId(index)}
      role="option"
      tabIndex={-1}
      aria-selected={isActive}
      data-active={isActive}
      onClick={() => onActivate(index)}
      onMouseMove={isActive ? undefined : () => onHover(index)}
      className={searchRowClass(isActive)}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-[0.625rem] bg-muted/40 text-muted-foreground">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-foreground">{title}</span>
        {detail && <span className="block truncate text-caption text-muted-foreground">{detail}</span>}
      </span>
    </Button>
  )
}

interface SearchGroupRowsProps {
  group: SearchGroup
  startIndex: number
  activeIndex: number
  outcome: ReturnType<typeof useGlobalSearch>['outcome']
  formatAmount: (amount: number) => string
  maskAmounts: boolean
  onActivate: (index: number) => void
  onHover: (index: number) => void
}

function SearchGroupRows({ group, startIndex, activeIndex, outcome, formatAmount, maskAmounts, onActivate, onHover }: SearchGroupRowsProps) {
  const headingId = `global-search-group-${group.id}`
  const moreIndex = startIndex + group.results.length
  const hidden = group.totalMatched - group.results.length
  return (
    <div role="group" aria-labelledby={headingId} className="mb-1">
      <p id={headingId} className="px-3 pb-1.5 pt-3 text-caption font-medium text-subtle-foreground">{group.label}</p>
      <div role="presentation" className="space-y-1">
        {group.results.map((result, position) => (
          <SearchResultRow
            key={result.id}
            result={result}
            index={startIndex + position}
            isActive={startIndex + position === activeIndex}
            tokens={outcome.tokens}
            leniency={outcome.leniency}
            amountText={typeof result.amount === 'number' ? formatAmount(result.amount) : null}
            maskAmounts={maskAmounts}
            onActivate={onActivate}
            onHover={onHover}
          />
        ))}
        {hidden > 0 && (
          // A row of its own, so the arrows reach what the cap left out as well as what it kept.
          <PlainRow
            index={moreIndex}
            isActive={moreIndex === activeIndex}
            icon={<ChevronDown className="size-4" aria-hidden />}
            title={hidden > MORE_RESULTS_STEP ? `Show ${MORE_RESULTS_STEP} more of ${hidden}` : `Show ${hidden} more`}
            onActivate={onActivate}
            onHover={onHover}
          />
        )}
      </div>
    </div>
  )
}
