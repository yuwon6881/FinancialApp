import { useCallback, useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { financialDate } from '../../lib/financialDate'
import { MORE_RESULTS_STEP, searchRecords, startingGroups, type CycleLabels, type SearchGroup, type SearchQueryOptions } from '../../lib/search/searchRecords'
import { buildSearchEntries, type SearchResult, type SearchSourceData } from '../../lib/search/searchSources'
import { searchOptionId } from './searchShellStyles'

export interface UseGlobalSearchOptions {
  data: SearchSourceData
  cycles?: CycleLabels
  recentSearches: readonly string[]
  initialQuery: string
  /** False while sensitive mode is on, so a query cannot probe a masked amount. */
  includeAmounts: boolean
  /** False once search is on its way out, when nothing in it should answer any more. */
  isListening: boolean
  isNewestModal: () => boolean
  onShown: () => void
  onClose: (shouldReturnFocus?: boolean) => void
  onOpenResult: (result: SearchResult) => void
  /** Hands the raw query to the Ledger's all-cycles search. */
  onSearchAllCycles: (query: string) => void
  /** A query led somewhere, which is what makes it worth offering again. */
  onQueryUsed: (query: string) => void
}

/** What the arrows walk and Enter opens, in the order it is drawn. */
type SearchRow =
  | { type: 'result'; result: SearchResult }
  | { type: 'more'; group: SearchGroup }
  | { type: 'all-cycles' }

const rowsOf = (groups: readonly SearchGroup[], hasQuery: boolean): SearchRow[] => [
  ...groups.flatMap((group): SearchRow[] => [
    ...group.results.map((result): SearchRow => ({ type: 'result', result })),
    ...(group.totalMatched > group.results.length ? [{ type: 'more' as const, group }] : []),
  ]),
  // Always offered, found or not: only the loaded cycles were searched, so "no matches" here is
  // never proof the record does not exist.
  ...(hasQuery ? [{ type: 'all-cycles' as const }] : []),
]

const namedDays = (): Record<string, string> => {
  const now = Date.now()
  return { today: financialDate(new Date(now)), yesterday: financialDate(new Date(now - 24 * 60 * 60 * 1000)) }
}

const NO_LIMITS: NonNullable<SearchQueryOptions['limits']> = {}

export function useGlobalSearch({
  data, cycles, recentSearches, initialQuery, includeAmounts, isListening, isNewestModal,
  onShown, onClose, onOpenResult, onSearchAllCycles, onQueryUsed,
}: UseGlobalSearchOptions) {
  const [query, setQuery] = useState(initialQuery)
  // The field answers every key at once; the list follows when there is time to draw it.
  const listedQuery = useDeferredValue(query)
  const [limits, setLimits] = useState(NO_LIMITS)
  // Nothing is picked before a word is typed, so a stray Enter starts nothing.
  const [pickedIndex, setPickedIndex] = useState(initialQuery.trim() ? 0 : -1)
  const [days] = useState(namedDays)
  const inputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const shouldScrollToActiveRef = useRef(false)

  const entries = useMemo(() => buildSearchEntries(data, { includeAmounts }), [data, includeAmounts])
  const find = (text: string) => searchRecords(entries, text, { namedDays: days, cycles, limits })
  const outcome = useMemo(
    () => searchRecords(entries, listedQuery, { namedDays: days, cycles, limits }),
    [entries, listedQuery, days, cycles, limits],
  )
  const starting = useMemo(() => startingGroups(recentSearches, data.actions ?? []), [recentSearches, data.actions])

  const listedText = listedQuery.trim()
  const hasListedQuery = listedText.length > 0
  const groups = hasListedQuery ? outcome.groups : starting
  const rows = useMemo(() => rowsOf(groups, hasListedQuery), [groups, hasListedQuery])
  const isStale = listedQuery !== query
  const activeIndex = isStale && !hasListedQuery ? -1 : Math.min(pickedIndex, rows.length - 1)

  // Before the next key can land: the shell's field leaves the page in this same commit, and until
  // this one has focus a letter typed between the two would be lost.
  useLayoutEffect(() => {
    onShown()
    const input = inputRef.current
    input?.focus({ preventScroll: true })
    // Typing may have begun in the shell this replaces, and goes on from its end.
    input?.setSelectionRange(input.value.length, input.value.length)
  }, [onShown])

  // Only after a key. The pointer picks rows too, and a row half out of view would pull the list
  // along under it.
  useEffect(() => {
    if (!shouldScrollToActiveRef.current) return
    shouldScrollToActiveRef.current = false
    if (activeIndex === 0) {
      if (scrollRef.current) scrollRef.current.scrollTop = 0
      return
    }
    document.getElementById(searchOptionId(activeIndex))?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' })
  }, [activeIndex])

  const updateQuery = (value: string) => {
    setQuery(value)
    setLimits(NO_LIMITS)
    setPickedIndex(value.trim() ? 0 : -1)
    if (scrollRef.current) scrollRef.current.scrollTop = 0
  }

  const clearQuery = () => {
    updateQuery('')
    inputRef.current?.focus()
  }

  const openRow = (row: SearchRow | undefined, text: string) => {
    if (!row) return
    switch (row.type) {
      case 'more': {
        // The pick stays where it is, which is now the first of the rows this brought in.
        const { id, results } = row.group
        setLimits(current => ({ ...current, [id]: results.length + MORE_RESULTS_STEP }))
        return
      }
      case 'all-cycles':
        onQueryUsed(text)
        onClose(false)
        onSearchAllCycles(text)
        return
      case 'result': {
        const { target, kind } = row.result
        if (target.to === 'query') {
          updateQuery(target.query)
          inputRef.current?.focus()
          return
        }
        if (text && kind !== 'page' && kind !== 'action') onQueryUsed(text)
        // An action often opens a form over the page, and closing that returns to what had focus.
        onClose(target.to === 'action')
        onOpenResult(row.result)
      }
    }
  }
  // Rows are memoized, so what they call has to stay the same function while it reads what is now.
  const openRowRef = useRef<(index: number) => void>(undefined)
  useEffect(() => {
    openRowRef.current = index => openRow(rows[index], listedText)
  })
  const openIndex = useCallback((index: number) => openRowRef.current?.(index), [])
  const pickIndex = useCallback((index: number) => setPickedIndex(index), [])

  const openActive = () => {
    if (!isStale) {
      openRow(rows[activeIndex], listedText)
      return
    }
    // Enter came before the list caught up. It means the words in the field, not the rows on screen.
    const text = query.trim()
    if (text) openRow(rowsOf(find(query).groups, true)[Math.max(0, pickedIndex)], text)
  }

  const moveTo = (index: number) => {
    shouldScrollToActiveRef.current = true
    setPickedIndex(index)
  }

  /**
   * Heard on the document: a click on a heading or an empty part of the panel leaves nothing
   * focused, and the arrows then did nothing while Tab walked the page behind.
   */
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !isNewestModal()) return
    if (event.key === 'Tab') {
      const controls = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(
        'input:not(:disabled), button:not(:disabled):not([tabindex="-1"])',
      ) ?? [])
      const index = controls.indexOf(document.activeElement as HTMLElement)
      const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length
      event.preventDefault()
      controls[next]?.focus()
      return
    }
    // With a modifier these move or select within the text that was typed.
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || rows.length === 0) return
    const last = rows.length - 1
    switch (event.key) {
      case 'ArrowDown': moveTo(activeIndex >= last ? 0 : activeIndex + 1); break
      case 'ArrowUp': moveTo(activeIndex <= 0 ? last : activeIndex - 1); break
      case 'Home': moveTo(0); break
      case 'End': moveTo(last); break
      case 'Enter':
        // Clear and Try again are buttons of their own, and press themselves.
        if (event.target instanceof HTMLButtonElement) return
        event.preventDefault()
        openActive()
        return
      default: return
    }
    event.preventDefault()
    inputRef.current?.focus({ preventScroll: true })
  })
  useEffect(() => {
    if (!isListening) return
    const onKeyDown = (event: KeyboardEvent) => handleKeyDown(event)
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [isListening])

  return {
    query, updateQuery, clearQuery, listedText, hasListedQuery, outcome, groups, rowCount: rows.length,
    activeIndex, openIndex, pickIndex, inputRef, scrollRef, panelRef,
  }
}
