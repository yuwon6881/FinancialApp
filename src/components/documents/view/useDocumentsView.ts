import { useState, useCallback, useEffect, useRef } from 'react'
import { useFinancialCatchUpListener } from '../../../lib/financialCatchUpEvents'
import type { VaultDocument, DocumentVaultUsage, TaxYearReliefSummary, DocumentRetentionReview, TaxReliefCategoryDefinition, TaxReliefSharedCap } from '../../../types'
import * as api from '../../../lib/api/documents'
import { EMPTY_RETENTION_REVIEW } from '../../../lib/documentRetention'
import type { DocumentSort } from '../../../lib/documentOrdering'
import { financialDate } from '../../../lib/financialDate'
import { getErrorMessage } from '../../../lib/errors'

function clampDocumentPage(totalCount: number, page: number, pageSize: number): number {
  if (totalCount <= 0) return 1
  return Math.max(1, Math.min(page, Math.ceil(totalCount / pageSize)))
}

export function useDocumentsView(showToast?: (message: string, title?: string, tone?: 'success' | 'error' | 'info' | 'warning') => void) {
  const [documents, setDocuments] = useState<VaultDocument[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [usage, setUsage] = useState<DocumentVaultUsage | null>(null)
  const [currentTaxYear, setCurrentTaxYear] = useState(() => Number(financialDate().slice(0, 4)))
  const [maxConfigurableTaxYear, setMaxConfigurableTaxYear] = useState<number | undefined>(undefined)
  const [availableYears, setAvailableYears] = useState<number[]>([])
  const [summary, setSummary] = useState<TaxYearReliefSummary | null>(null)
  const [retentionReview, setRetentionReview] = useState<DocumentRetentionReview>(EMPTY_RETENTION_REVIEW)
  const [reliefCategories, setReliefCategories] = useState<TaxReliefCategoryDefinition[]>([])
  const [sharedCaps, setSharedCaps] = useState<TaxReliefSharedCap[] | undefined>(undefined)
  const [reliefCategoriesByTaxYear, setReliefCategoriesByTaxYear] = useState<Record<number, TaxReliefCategoryDefinition[]>>({})
  // The year `summary` and `reliefCategories` describe, which can differ from the list filter.
  const [reliefTaxYear, setReliefTaxYear] = useState<number | undefined>(undefined)

  const [taxYear, setTaxYear] = useState<number | undefined>(undefined)
  const [selectedReliefCategories, setSelectedReliefCategories] = useState<string[]>([])
  const [sortOrder, setSortOrder] = useState<DocumentSort>('uploaded-desc')
  
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [isTaxInsightsLoading, setIsTaxInsightsLoading] = useState(true)
  const [hasLoadedYears, setHasLoadedYears] = useState(false)
  const [hasLoadedDocuments, setHasLoadedDocuments] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(10)
  const [categoryRefresh, setCategoryRefresh] = useState(0)
  const requestIdRef = useRef(0)
  const requestedCategoryYearsRef = useRef(new Set<number>())
  const taxInsightsRequestIdRef = useRef(0)
  const queryKeyRef = useRef<string | null>(null)
  const overviewYearRef = useRef<number | undefined>(undefined)

  const applyOverview = useCallback((overview: api.DocumentOverview, requestedTaxYear?: number, initialize = false) => {
    const matchesRequestedYear = requestedTaxYear === undefined || overview.selectedTaxYear === requestedTaxYear
    // An empty vault still gets a year to describe (the current one) so its first relief category
    // can be set up, but the document list is only narrowed to a year that holds a document.
    const initialListYear = overview.selectedTaxYear !== null && overview.availableYears.includes(overview.selectedTaxYear)
      ? overview.selectedTaxYear
      : undefined
    if (initialize || matchesRequestedYear) {
      overviewYearRef.current = initialize ? initialListYear : requestedTaxYear
    }
    if (overview.currentTaxYear) setCurrentTaxYear(overview.currentTaxYear)
    setMaxConfigurableTaxYear(overview.maxConfigurableTaxYear)
    setUsage(overview.usage)
    setAvailableYears(overview.availableYears)
    if (!initialize && requestedTaxYear !== undefined && !matchesRequestedYear && !overview.availableYears.includes(requestedTaxYear)) {
      setTaxYear(overview.availableYears[0])
    }
    setRetentionReview(overview.retention)
    // A partial refresh describes the server's default tax year. Do not replace a mounted user's
    // selected-year summary with that other year's values; fetch the requested year once below.
    if (initialize || matchesRequestedYear || requestedTaxYear === undefined) {
      setSummary(overview.summary)
      setReliefCategories(overview.reliefCategories)
      setSharedCaps(overview.sharedCaps)
      setReliefTaxYear(overview.selectedTaxYear ?? undefined)
      if (overview.selectedTaxYear !== null) {
        const selectedYear = overview.selectedTaxYear
        requestedCategoryYearsRef.current.add(selectedYear)
        setReliefCategoriesByTaxYear(current => ({ ...current, [selectedYear]: overview.reliefCategories }))
      }
    }
    if (initialize) setTaxYear(initialListYear)
    return matchesRequestedYear
  }, [])

  const loadDocuments = useCallback(async (isRefresh = false, rethrowOnError = false) => {
    const requestId = ++requestIdRef.current
    try {
      setIsLoading(true)
      setLoadError(null)
      const currentPage = isRefresh ? 1 : page
      const skip = (currentPage - 1) * pageSize
      const res = await api.listDocuments(taxYear, undefined, skip, pageSize, selectedReliefCategories, sortOrder)

      if (requestId !== requestIdRef.current) return
      setDocuments(res.items)
      setTotalCount(res.totalCount)
      if (isRefresh) setPage(1)
      // A reload that keeps the page can find it emptied by deletions elsewhere; land on the last
      // page that still has documents (the page effect reloads it).
      else if (currentPage > 1 && res.items.length === 0 && res.totalCount > 0) {
        setPage(Math.ceil(res.totalCount / pageSize))
      }
    } catch (err) {
      if (requestId === requestIdRef.current) {
        setLoadError(getErrorMessage(err, 'Your documents could not be loaded. Check your connection and try again.'))
      }
      if (rethrowOnError) throw err
    } finally {
      if (requestId === requestIdRef.current) {
        setIsLoading(false)
        setHasLoadedDocuments(true)
      }
    }
  }, [page, pageSize, taxYear, selectedReliefCategories, sortOrder])

  const loadOverview = useCallback(async (requestedTaxYear?: number, initialize = false, rethrowOnError = false) => {
    const requestId = ++taxInsightsRequestIdRef.current
    // Recorded when asked for, not when answered. Going back to a year while another one was still
    // loading found its own number here, asked for nothing, and was then given the other year's
    // figures when they arrived.
    if (!initialize) overviewYearRef.current = requestedTaxYear
    setOverviewError(null)
    setIsTaxInsightsLoading(true)
    try {
      const overview = await api.getDocumentOverview(requestedTaxYear)
      if (requestId !== taxInsightsRequestIdRef.current) return
      applyOverview(overview, requestedTaxYear, initialize)
      // Merged, never replaced. The list can show documents from several tax years at once (the
      // "All years" filter), and each row's category picker reads this map by the document's own
      // tax year — so discarding the years the overview is not about left those rows with an empty
      // picker and no way to see or change a category the document already had.
    } catch (err) {
      if (requestId !== taxInsightsRequestIdRef.current) return
      setOverviewError('Tax relief totals, storage usage, and downloads may be unavailable.')
      if (rethrowOnError) throw err
    } finally {
      if (requestId === taxInsightsRequestIdRef.current) {
        setIsTaxInsightsLoading(false)
        setHasLoadedYears(true)
      }
    }
  }, [applyOverview])

  useEffect(() => {
    void loadOverview(undefined, true)
  }, [loadOverview])

  useEffect(() => {
    if (!hasLoadedYears) return

    const queryKey = JSON.stringify([taxYear ?? 'all', pageSize, [...selectedReliefCategories].sort(), sortOrder])
    const queryChanged = queryKeyRef.current !== queryKey
    queryKeyRef.current = queryKey

    // A filter/page-size change always starts at page one. If the user was on a later page,
    // update the visible page first and let this effect run again so the request uses the
    // state that the pagination control displays. This also means page 1 is fetched when the
    // user navigates backwards; the old `page > 1` guard left that page visibly stale.
    if (queryChanged && page !== 1) {
      setPage(1)
      return
    }

    void loadDocuments()
  }, [hasLoadedYears, page, pageSize, taxYear, selectedReliefCategories, sortOrder, loadDocuments])

  useEffect(() => {
    if (!hasLoadedYears || overviewYearRef.current === taxYear) return
    void loadOverview(taxYear)
  }, [hasLoadedYears, loadOverview, taxYear])

  // A transaction outbox batch can upload, unlink, or delete Vault documents after the ledger
  // row is acknowledged. Refresh an already-mounted Vault without making the ledger wait for a
  // second full bootstrap; an unmounted view simply performs its authoritative load on mount.
  useEffect(() => {
    const refreshAfterSync = (event: Event) => {
      const detail = (event as CustomEvent<{
        overview?: api.DocumentOverview
        acknowledge?: (work: Promise<void>) => void
      }>).detail
      const work = (async () => {
        let matchesRequestedYear = true
        if (detail?.overview) {
          matchesRequestedYear = applyOverview(detail.overview, taxYear)
          if (matchesRequestedYear && hasLoadedYears) {
            // Newer than anything still on its way, which must not land on top of it.
            taxInsightsRequestIdRef.current++
            setIsTaxInsightsLoading(false)
            setOverviewError(null)
          }
        } else {
          await loadOverview(taxYear, false, true)
        }
        if (!matchesRequestedYear && taxYear !== undefined) {
          await loadOverview(taxYear, false, true)
        }
        // The partial contract intentionally carries overview data, not a paged list. Refresh the
        // mounted page separately so document add/delete/category changes are visible immediately.
        // Keep the page the user is reading: with live cross-device refresh this runs on any change
        // to the account, and jumping back to page one would lose their place.
        await loadDocuments(false, true)
      })()
      if (detail?.acknowledge) detail.acknowledge(work)
      else void work.catch(() => undefined)
    }
    window.addEventListener('documents-sync', refreshAfterSync)
    return () => window.removeEventListener('documents-sync', refreshAfterSync)
  }, [applyOverview, hasLoadedYears, loadDocuments, loadOverview, taxYear])

  // Fetch only years visible on this page, batching mixed-year results.
  useEffect(() => {
    const missingYears = [...new Set(documents.map(document => document.taxYear))]
      .filter(year => !requestedCategoryYearsRef.current.has(year))
    if (missingYears.length === 0) return

    if (missingYears.length > 1) {
      missingYears.forEach(year => requestedCategoryYearsRef.current.add(year))
      void api.getTaxReliefCategoryBatch(missingYears)
        .then(batch => setReliefCategoriesByTaxYear(current => ({ ...current, ...batch })))
        .catch(() => {
          missingYears.forEach(year => requestedCategoryYearsRef.current.delete(year))
        })
      return
    }
    for (const year of missingYears) {
      requestedCategoryYearsRef.current.add(year)
      void api.getTaxReliefCategories(year)
        .then(categories => setReliefCategoriesByTaxYear(current => ({ ...current, [year]: categories })))
        .catch(() => {
          // A year that could not be loaded is asked for again the next time its documents are
          // listed; leaving it marked as requested would make one failure permanent for the session.
          requestedCategoryYearsRef.current.delete(year)
        })
    }
  }, [documents, categoryRefresh])

  /** A limit changed in one year also changes the later years that carry it forward. */
  const refreshReliefCategories = useCallback(() => {
    requestedCategoryYearsRef.current.clear()
    setCategoryRefresh(value => value + 1)
  }, [])

  // Another device can edit any year's relief categories. Forget which years were asked for, so the
  // list reload that the same catch-up's document sync triggers fetches each visible year again.
  useFinancialCatchUpListener(() => requestedCategoryYearsRef.current.clear())

  // A year change starts the relief filter afresh, except when the change was made *by* a request
  // to show one category's documents for that year (see showReliefCategory below).
  const pendingReliefFocusRef = useRef<string | null>(null)
  useEffect(() => {
    const pending = pendingReliefFocusRef.current
    pendingReliefFocusRef.current = null
    setSelectedReliefCategories(pending ? [pending] : [])
  }, [taxYear])

  /**
   * Narrows the documents to exactly one relief category -- what the tracker's "n docs" link asks
   * for. With `year`, the list moves to that tax year first, because the tracker's counts describe
   * one year and an all-years list under them would not match.
   */
  const showReliefCategory = useCallback((categoryId: string, year?: number) => {
    if (year !== undefined && year !== taxYear) {
      pendingReliefFocusRef.current = categoryId
      setTaxYear(year)
      return
    }
    setSelectedReliefCategories([categoryId])
  }, [taxYear])

  const toggleReliefCategory = useCallback((categoryId: string) => {
    setSelectedReliefCategories(current => current.includes(categoryId)
      ? current.filter(id => id !== categoryId)
      : [...current, categoryId])
  }, [])

  const clearReliefCategory = useCallback((categoryId: string) => {
    setSelectedReliefCategories(current => current.filter(id => id !== categoryId))
  }, [])

  const clearAllReliefCategories = useCallback(() => setSelectedReliefCategories([]), [])

  const deleteDocument = async (id: number) => {
    await api.deleteDocument(id)
    const nextTotalCount = Math.max(0, totalCount - 1)
    setDocuments(docs => docs.filter(d => d.id !== id))
    setTotalCount(nextTotalCount)
    const nextPage = clampDocumentPage(nextTotalCount, page, pageSize)
    if (nextPage !== page) setPage(nextPage)
    else if (nextTotalCount > 0) await loadDocuments()
    void loadOverview(taxYear)
  }

  const updateDocumentMetadata = async (
    id: number,
    updates: Pick<Partial<VaultDocument>, 'taxYear' | 'transactionId' | 'reliefCategory' | 'amount' | 'amountCurrency'> & {
      amountStatus?: 'Confirmed' | 'NeedsReview'
    },
  ) => {
    const updated = await api.updateDocument(id, updates)
    setDocuments(docs => docs.map(d => d.id === id ? updated : d))
    showToast?.('Document updated.', 'Saved', 'success')
  }

  const bulkUpdateDocumentCategories = useCallback(async (
    updates: api.BulkDocumentCategoryUpdate[],
  ) => {
    const results = await api.bulkUpdateDocumentCategories(updates)
    const categoryById = new Map(updates.map(update => [update.id, update.reliefCategory]))
    const updatedIds = new Set(results.filter(result => result.updated).map(result => result.id))
    setDocuments(current => current.map(document => updatedIds.has(document.id)
      ? { ...document, reliefCategory: categoryById.get(document.id) ?? document.reliefCategory }
      : document))
    await Promise.all([
      selectedReliefCategories.length === 0 ? Promise.resolve() : loadDocuments(),
      loadOverview(taxYear),
    ])
    return results
  }, [loadDocuments, loadOverview, selectedReliefCategories, taxYear])

  const bulkDelete = async (ids: number[]) => {
    const results = await api.bulkDeleteDocuments(ids)
    const deletedIds = new Set(results.filter(result => result.deleted).map(result => result.id))
    const nextTotalCount = Math.max(0, totalCount - deletedIds.size)
    setDocuments(current => current.filter(document => !deletedIds.has(document.id)))
    setTotalCount(nextTotalCount)
    const nextPage = clampDocumentPage(nextTotalCount, page, pageSize)
    if (nextPage !== page) setPage(nextPage)
    else if (nextTotalCount > 0) await loadDocuments()
    await loadOverview(taxYear)
    return results
  }

  return {
    documents,
    totalCount,
    usage,
    currentTaxYear,
    maxConfigurableTaxYear,
    availableYears,
    summary,
    retentionReview,
    reliefCategories,
    sharedCaps,
    reliefCategoriesByTaxYear,
    reliefTaxYear,
    isLoading,
    loadError,
    overviewError,
    isTaxInsightsLoading,
    hasLoadedYears,
    isInitialLoading: !hasLoadedYears || !hasLoadedDocuments,
    page,
    setPage,
    pageSize,
    setPageSize,
    taxYear,
    setTaxYear,
    selectedReliefCategories,
    toggleReliefCategory,
    showReliefCategory,
    clearReliefCategory,
    clearAllReliefCategories,
    sortOrder,
    setSortOrder,
    loadDocuments,
    loadOverview,
    refreshReliefCategories,
    deleteDocument,
    updateDocumentMetadata,
    bulkUpdateDocumentCategories,
    bulkDelete,
  }
}
