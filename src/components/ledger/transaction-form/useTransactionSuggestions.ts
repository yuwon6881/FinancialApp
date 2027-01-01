import { useState, useRef, useCallback, useEffect } from 'react'
import { suggestTransactionCategories, suggestTransactionNotes, type CategorySuggestion, type TransactionNoteSuggestion } from '../../../lib/api'
import { isSelectableTransactionCategory } from '../../../lib/categoryFlow'

export interface UseTransactionSuggestionsOptions {
  categories: any[]
  editingTxId: string | null
  showAddForm: boolean
  txType: 'inflow' | 'outflow' | 'transfer'
  activeSuggestionEntries: any[]
  category: string
  ledgerCategory: string
}

interface CategoryLike {
  name?: string
  type?: string | null
  isPendingDelete?: boolean
}

export function getSelectableCategoryNames(categories: CategoryLike[], txType?: 'inflow' | 'outflow'): string[] {
  return categories
    .filter(category => isSelectableTransactionCategory(category, txType))
    .map(category => category.name?.trim())
    .filter((name): name is string => !!name)
}

export function useTransactionSuggestions(options: UseTransactionSuggestionsOptions) {
  const { categories, editingTxId, showAddForm, txType, activeSuggestionEntries, category, ledgerCategory } = options

  const [categorySuggestions, setCategorySuggestions] = useState<CategorySuggestion[]>([])
  const [isSuggestingCategory, setIsSuggestingCategory] = useState(false)
  const [categorySuggestionUnavailable, setCategorySuggestionUnavailable] = useState(false)

  const [noteSuggestions, setNoteSuggestions] = useState<TransactionNoteSuggestion[]>([])
  const [showNoteSuggestions, setShowNoteSuggestions] = useState(false)
  const [isSuggestingNote, setIsSuggestingNote] = useState(false)
  const [noteSuggestionUnavailable, setNoteSuggestionUnavailable] = useState(false)

  const categorySuggestionAbortRef = useRef<AbortController | null>(null)
  const categorySuggestionRequestSeqRef = useRef(0)
  const lastCategorySuggestionKeyRef = useRef<string | null>(null)

  // The request fires a moment after the description is left, by when a category can be picked.
  const categoryRef = useRef(category)
  useEffect(() => {
    categoryRef.current = category
  }, [category])

  const noteSuggestionAbortRef = useRef<AbortController | null>(null)
  const noteSuggestionRequestSeqRef = useRef(0)

  const clearSuggestions = useCallback(() => {
    categorySuggestionRequestSeqRef.current += 1
    noteSuggestionRequestSeqRef.current += 1
    setCategorySuggestions([])
    setCategorySuggestionUnavailable(false)
    setNoteSuggestions([])
    setShowNoteSuggestions(false)
    setIsSuggestingCategory(false)
    setIsSuggestingNote(false)
    setNoteSuggestionUnavailable(false)
    lastCategorySuggestionKeyRef.current = null
    categorySuggestionAbortRef.current?.abort()
    noteSuggestionAbortRef.current?.abort()
  }, [])

  useEffect(() => {
    clearSuggestions()
  }, [txType, showAddForm, clearSuggestions])

  const requestCategorySuggestions = useCallback(async (
    description: string,
    autocompletedDescription: string | null,
  ): Promise<CategorySuggestion[]> => {
    const trimmedDescription = description.trim()
    const requestedTxType = txType === 'inflow' ? 'inflow' : 'outflow'
    if (
      !showAddForm ||
      editingTxId ||
      txType === 'transfer' ||
      trimmedDescription.length < 2 ||
      categories.length === 0 ||
      // Nothing to suggest once it is chosen, and nobody to ask while offline.
      categoryRef.current ||
      !navigator.onLine ||
      (autocompletedDescription && autocompletedDescription.trim() === trimmedDescription)
    ) {
      return []
    }

    const categoryNames = getSelectableCategoryNames(categories, requestedTxType)
    if (categoryNames.length === 0) return []
    const requestKey = JSON.stringify([trimmedDescription.toLowerCase(), requestedTxType, categoryNames])
    if (lastCategorySuggestionKeyRef.current === requestKey && categorySuggestions.length > 0) return categorySuggestions
    if (lastCategorySuggestionKeyRef.current === requestKey) return []
    lastCategorySuggestionKeyRef.current = requestKey
    categorySuggestionAbortRef.current?.abort()
    const controller = new AbortController()
    categorySuggestionAbortRef.current = controller
    const requestSeq = categorySuggestionRequestSeqRef.current + 1
    categorySuggestionRequestSeqRef.current = requestSeq
    setIsSuggestingCategory(true)
    setCategorySuggestionUnavailable(false)

    try {
      const suggestions = await suggestTransactionCategories({
        description: trimmedDescription,
        txType: requestedTxType,
        categories: categoryNames,
      }, controller.signal)

      if (categorySuggestionRequestSeqRef.current !== requestSeq) return []
      setCategorySuggestions(suggestions)
      return suggestions
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return []
      if (categorySuggestionRequestSeqRef.current === requestSeq) {
        setCategorySuggestions([])
        setCategorySuggestionUnavailable(true)
        lastCategorySuggestionKeyRef.current = null
      }
      return []
    } finally {
      if (categorySuggestionRequestSeqRef.current === requestSeq) {
        setIsSuggestingCategory(false)
      }
    }
  }, [categories, categorySuggestions, editingTxId, showAddForm, txType])

  /**
   * An `auto` request comes from the typing pause, not a tap on the AI button, so it stays quiet:
   * the popover opens only when there is something to offer, never to say "nothing found" or "unavailable".
   */
  const requestNoteSuggestions = useCallback(async (trimmedDescription: string, options?: { auto?: boolean }) => {
    if (!showAddForm || txType === 'transfer' || trimmedDescription.length < 2) return
    const auto = options?.auto === true
    // Unasked and out of reach. The AI button still tries, and says so when it cannot.
    if (auto && !navigator.onLine) return

    noteSuggestionAbortRef.current?.abort()
    const controller = new AbortController()
    noteSuggestionAbortRef.current = controller
    const requestSeq = noteSuggestionRequestSeqRef.current + 1
    noteSuggestionRequestSeqRef.current = requestSeq

    setShowNoteSuggestions(!auto)
    setIsSuggestingNote(true)
    setNoteSuggestionUnavailable(false)

    try {
      const suggestions = await suggestTransactionNotes({
        description: trimmedDescription,
        category,
        ledgerCategory,
        txType,
        historyDescriptions: activeSuggestionEntries
          .map(s => s.description?.trim())
          .filter((d): d is string => !!d)
          .map(d => d.length > 150 ? d.slice(0, 150) : d)
          .slice(0, 10)
      }, controller.signal)

      if (noteSuggestionRequestSeqRef.current !== requestSeq) return
      setNoteSuggestions(suggestions)
      if (auto && suggestions.length > 0) setShowNoteSuggestions(true)
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return
      if (noteSuggestionRequestSeqRef.current === requestSeq) {
        setNoteSuggestions([])
        setNoteSuggestionUnavailable(!auto)
      }
    } finally {
      if (noteSuggestionRequestSeqRef.current === requestSeq) {
        setIsSuggestingNote(false)
      }
    }
  }, [activeSuggestionEntries, category, ledgerCategory, showAddForm, txType])

  useEffect(() => {
    return () => {
      categorySuggestionAbortRef.current?.abort()
      noteSuggestionAbortRef.current?.abort()
    }
  }, [])

  return {
    categorySuggestions,
    isSuggestingCategory,
    categorySuggestionUnavailable,
    noteSuggestions,
    setNoteSuggestions,
    showNoteSuggestions,
    setShowNoteSuggestions,
    isSuggestingNote,
    setIsSuggestingNote,
    noteSuggestionUnavailable,
    requestCategorySuggestions,
    requestNoteSuggestions,
    clearSuggestions,
  }
}
