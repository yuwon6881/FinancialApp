import { CustomSelect } from './ui/CustomSelect'
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Download, Loader2, UploadCloud } from 'lucide-react'
import { DocumentUploadSheet } from './documents/DocumentUploadSheet'
import { VaultRetentionNotice } from './documents/VaultRetentionNotice'
import { useDocumentsView } from './documents/view/useDocumentsView'
import { ActiveReliefFilters, DocumentFilterBar } from './documents/view/DocumentFilterBar'
import { StorageUsageMeter } from './documents/view/StorageUsageMeter'
import { DocumentList } from './documents/view/DocumentList'
import { DocumentPagination } from './documents/view/DocumentPagination'
import { DocumentsLoadError } from './documents/view/DocumentsLoadError'
import { DocumentReviewSheet, type DocumentReviewRequest } from './documents/view/DocumentReviewSheet'
import type { UpdateDocumentFn } from './documents/view/documentRowParts'
import type { VaultDocument } from '../types'
import { useAppPrefs, useAppSync, useAppUi } from '../contexts/AppContext'
import { TaxReliefOverview } from './documents/view/TaxReliefOverview'
import { DocumentDeleteModals } from './documents/view/DocumentDeleteModals'
import * as documentsApi from '../lib/api/documents'
import { getErrorMessage } from '../lib/errors'
import { buildMutationSuccessToast } from '../lib/mutationToast'
import { Button } from './ui/Button'
import { Skeleton } from './ui/Skeleton'
import { VaultBodySkeleton } from './ui/skeletons/WealthPageSkeletons'
import { createFinalId } from '../lib/outbox'
import { motionSafeScrollBehavior } from '../lib/motionPreference'
import { useOptimisticList } from '../lib/useOptimisticList'
import { Badge } from './ui/Badge'
import { SectionHeader } from './ui/SectionHeader'

interface DocumentsViewProps {
  onNavigateToTransaction?: (transactionId: string) => Promise<void> | void
}

export function DocumentsView({ onNavigateToTransaction }: DocumentsViewProps) {
  const { showToast, guardSensitive } = useAppUi()
  const { currency, hideSensitive } = useAppPrefs()
  const { operations = [], failedOperations = [], activeSyncIds = [], deletingId, queueMutation } = useAppSync()

  const {
    documents: serverDocuments,
    usage,
    currentTaxYear,
    availableYears,
    summary,
    retentionReview,
    reliefCategories,
    reliefCategoriesByTaxYear,
    reliefTaxYear,
    isLoading,
    loadError,
    overviewError,
    isTaxInsightsLoading,
    hasLoadedYears,
    isInitialLoading,
    taxYear,
    setTaxYear,
    selectedReliefCategories,
    toggleReliefCategory,
    showReliefCategory,
    clearReliefCategory,
    clearAllReliefCategories,
    sortOrder,
    setSortOrder,
    page,
    setPage,
    pageSize,
    setPageSize,
    totalCount,
    loadDocuments,
    loadOverview,
    deleteDocument,
    bulkDelete,
  } = useDocumentsView(showToast)

  const [isUploadSheetOpen, setIsUploadSheetOpen] = useState(false)
  const [docToDelete, setDocToDelete] = useState<number | null>(null)
  const [deletingDocumentId, setDeletingDocumentId] = useState<number | null>(null)
  const [deletingDocumentIds, setDeletingDocumentIds] = useState<Set<number>>(new Set())
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)
  const [isDownloadingArchive, setIsDownloadingArchive] = useState(false)
  const [isDownloadingSelection, setIsDownloadingSelection] = useState(false)
  const refreshedCategoryOpsRef = useRef(new Set<string>())
  const documentsSectionRef = useRef<HTMLElement>(null)
  const refreshedDocumentOpsRef = useRef(new Set<string>())

  const vaultDocumentOperations = useMemo(() => operations.filter(operation =>
    operation.entity === 'vaultDocument',
  ), [operations])
  const outboxSyncingDocumentIds = useMemo(() => new Set(
    vaultDocumentOperations
      .filter(operation => activeSyncIds.includes(operation.id))
      .map(operation => Number(operation.targetId)),
  ), [activeSyncIds, vaultDocumentOperations])
  const failedDocumentIds = useMemo(() => new Set(
    failedOperations
      .filter(operation => operation.entity === 'vaultDocument')
      .map(operation => Number(operation.targetId)),
  ), [failedOperations])
  const visibleSyncingDocumentIds = outboxSyncingDocumentIds
  const documents = useOptimisticList(serverDocuments, vaultDocumentOperations, 'vaultDocument')

  const addDocumentIds = (setter: Dispatch<SetStateAction<Set<number>>>, ids: number[]) => {
    setter(current => {
      const next = new Set(current)
      ids.forEach(id => next.add(id))
      return next
    })
  }

  const removeDocumentIds = (setter: Dispatch<SetStateAction<Set<number>>>, ids: number[]) => {
    setter(current => {
      const next = new Set(current)
      ids.forEach(id => next.delete(id))
      return next
    })
  }

  // Every document edit -- amount, relief category -- goes through the outbox: it shows at once,
  // survives going offline, and the toast offers Undo. That is what lets a category change save on
  // pick instead of waiting behind a separate "Save categories" step.
  const queueDocumentUpdate = async (document: VaultDocument, updates: Parameters<UpdateDocumentFn>[1]) => {
    if (!guardSensitive() || !queueMutation) return
    queueMutation('vaultDocument', 'update', String(document.id), {
      ...updates,
      name: document.originalFileName,
      undoSnapshot: document,
    })
  }
  const [reviewRequest, setReviewRequest] = useState<DocumentReviewRequest | null>(null)
  const [isReliefOpen, setIsReliefOpen] = useState(false)

  const selectedReliefYear = taxYear ?? currentTaxYear
  const taxReliefOperations = useMemo(() => operations.filter(operation =>
    operation.entity === 'taxReliefCategory'
    && operation.payload?.taxYear === selectedReliefYear,
  ), [operations, selectedReliefYear])
  const optimisticReliefCategories = useOptimisticList(reliefCategories, taxReliefOperations, 'taxReliefCategory')

  useEffect(() => {
    const newlyCompleted = taxReliefOperations.filter(operation =>
      operation.isCompleted && !refreshedCategoryOpsRef.current.has(operation.id),
    )
    if (newlyCompleted.length === 0) return
    newlyCompleted.forEach(operation => refreshedCategoryOpsRef.current.add(operation.id))
    void loadOverview(taxYear)
  }, [loadOverview, taxReliefOperations, taxYear])

  useEffect(() => {
    const newlyCompleted = vaultDocumentOperations.filter(operation =>
      operation.isCompleted && !refreshedDocumentOpsRef.current.has(operation.id),
    )
    if (newlyCompleted.length === 0) return
    newlyCompleted.forEach(operation => refreshedDocumentOpsRef.current.add(operation.id))
    void loadDocuments()
    void loadOverview(taxYear)
  }, [loadDocuments, loadOverview, taxYear, vaultDocumentOperations])

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const visibleIds = documents.map(document => document.id)
  const selectedVisibleCount = visibleIds.filter(id => selectedIds.has(id)).length
  const allVisibleSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length
  const someVisibleSelected = selectedVisibleCount > 0 && !allVisibleSelected

  useEffect(() => {
    setSelectedIds(new Set())
  }, [taxYear, selectedReliefCategories, sortOrder, pageSize])

  useEffect(() => {
    if (!hideSensitive) return
    setIsUploadSheetOpen(false)
    setReviewRequest(null)
    setDocToDelete(null)
    setIsBulkDeleteOpen(false)
  }, [hideSensitive])

  const openUpload = () => {
    if (!guardSensitive()) return
    setIsUploadSheetOpen(true)
  }
  const downloadLabel = isDownloadingArchive ? 'Preparing ZIP…' : taxYear ? `Download ${taxYear}` : 'Download all'
  const yearOptions = [
    { value: 'all', label: 'All years' },
    ...Array.from(new Set([...availableYears, ...Array.from({ length: 8 }, (_, index) => currentTaxYear - index)]))
      .sort((left, right) => right - left)
      .map(year => ({ value: String(year), label: String(year) })),
  ]
  const isFiltered = taxYear !== undefined || selectedReliefCategories.length > 0
  const isEmptyVault = !isInitialLoading && usage?.documentCount === 0 && totalCount === 0 && !isFiltered
  // Counts come from the tracker's summary, which describes one tax year, so they are only shown
  // when the list is showing that same year.
  const countsByCategory = summary && summary.taxYear === taxYear
    ? new Map(summary.categories.map(category => [category.id, category.documentCount]))
    : null
  const reliefOptions = reliefCategories.map(category => ({
    id: category.id,
    name: category.name,
    count: countsByCategory ? countsByCategory.get(category.id) ?? 0 : undefined,
  }))
  // The tracker's "n docs" link: narrow the list to that one category, in the tracker's year, and
  // bring the list into view with focus on it so a keyboard or screen reader follows the jump.
  const showReliefDocuments = (categoryId: string) => {
    showReliefCategory(categoryId, summary?.taxYear ?? selectedReliefYear)
    const section = documentsSectionRef.current
    if (!section) return
    section.scrollIntoView?.({ behavior: motionSafeScrollBehavior(), block: 'start' })
    section.focus({ preventScroll: true })
  }

  // Counted from the same summary as the relief line, so the two always agree.
  const pendingReviewCount = summary?.categories.reduce((total, category) => total + (category.pendingReviewCount ?? 0), 0) ?? 0

  const toggleSelectAllVisible = () => {
    setSelectedIds(current => {
      const next = new Set(current)
      if (allVisibleSelected) visibleIds.forEach(id => next.delete(id))
      else visibleIds.forEach(id => next.add(id))
      return next
    })
  }

  const filters = ((!isEmptyVault && (!isInitialLoading || availableYears.length > 0)) || loadError) && (
    <DocumentFilterBar
      sortOrder={sortOrder}
      setSortOrder={setSortOrder}
      reliefOptions={reliefOptions}
      selectedReliefIds={selectedReliefCategories}
      onToggleReliefCategory={toggleReliefCategory}
      onClearAllReliefCategories={clearAllReliefCategories}
    />
  )

  const header = (
    <header className="pt-1">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 sm:gap-x-3">
        <h1 className="text-title text-foreground sm:text-display">Vault</h1>
        {/* The year sets the whole page: the relief line and the documents both follow it. */}
        <CustomSelect ariaLabel="Vault tax year" className="w-28 sm:w-32"
          value={String(taxYear ?? 'all')}
          disabled={!hasLoadedYears}
          onChange={value => setTaxYear(value === 'all' ? undefined : Number(value))}
          options={yearOptions}
        />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            variant="secondary"
            type="button"
            disabled={hideSensitive || isInitialLoading || isDownloadingArchive || !usage?.documentCount || (taxYear !== undefined && totalCount === 0 && selectedReliefCategories.length === 0)}
            onClick={() => {
              if (!guardSensitive()) return
              setIsDownloadingArchive(true)
              void documentsApi.downloadDocumentArchive(taxYear).catch(error =>
                showToast(getErrorMessage(error, 'The ZIP archive could not be prepared.'), 'Download Failed', 'error'))
                .finally(() => setIsDownloadingArchive(false))
            }}
            aria-label={downloadLabel}
            title={downloadLabel}
            className="size-11 shrink-0 p-0 sm:size-auto sm:px-4 lg:size-auto"
          >
            {isDownloadingArchive
              ? <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              : <Download className="size-4" aria-hidden="true" />}
            <span className="hidden whitespace-nowrap sm:inline">{downloadLabel}</span>
          </Button>
          <Button
            variant="primary"
            type="button"
            disabled={hideSensitive || isInitialLoading}
            onClick={openUpload}
            className="shrink-0 whitespace-nowrap px-4"
          >
            <UploadCloud className="size-4" aria-hidden="true" />
            Upload
          </Button>
        </div>
      </div>
      <p className="mt-1 hidden text-body text-muted-foreground sm:block">Receipts, invoices and statements, kept for tax season.</p>
      {!hasLoadedYears
        ? <div className="mt-1.5 flex h-4 items-center sm:mt-2"><Skeleton className="h-3 w-56 max-w-full" /></div>
        : <StorageUsageMeter usage={usage} className="mt-1.5 sm:mt-2" />}
    </header>
  )

  if (!hasLoadedYears) {
    return (
      <div data-testid="documents-skeleton" className="space-y-5" aria-busy="true">
        {header}
        <VaultBodySkeleton />
      </div>
    )
  }

  return (
    <div data-testid={isInitialLoading ? 'documents-skeleton' : undefined} className="space-y-5" aria-busy={isInitialLoading}>
      {header}

      <VaultRetentionNotice review={retentionReview} />

      {/* Always shown once a year is known, even for an empty vault: an upload needs a relief
          category, and Manage limits here is where the first one is set up. While another year's
          reliefs load, the line holds its place so the documents below it do not move. */}
      {(reliefTaxYear === selectedReliefYear || isTaxInsightsLoading) && (
        <TaxReliefOverview key={selectedReliefYear} currentYear={currentTaxYear}
          summary={reliefTaxYear === selectedReliefYear ? summary : null}
          categories={reliefTaxYear === selectedReliefYear ? optimisticReliefCategories : []}
          taxYear={selectedReliefYear}
          currency={currency}
          isLoading={isTaxInsightsLoading}
          isOpen={isReliefOpen}
          onToggle={() => setIsReliefOpen(open => !open)}
          reviewCount={summary?.taxYear === selectedReliefYear ? pendingReviewCount : 0}
          onReview={() => { if (guardSensitive()) setReviewRequest({ taxYear: selectedReliefYear }) }}
          selectedReliefCategories={selectedReliefCategories}
          onShowReliefDocuments={showReliefDocuments}
          onAddCategory={async input => {
            if (!guardSensitive()) return
            if (selectedReliefYear === undefined) throw new Error('Choose a tax year first.')
            queueMutation?.('taxReliefCategory', 'add', createFinalId('taxReliefCategory'), {
              ...input,
              taxYear: selectedReliefYear,
            })
          }}
          onUpdateCategory={async (categoryId, input) => {
            if (!guardSensitive()) return
            if (selectedReliefYear === undefined) throw new Error('Choose a tax year first.')
            const category = optimisticReliefCategories.find(item => item.id === categoryId)
            queueMutation?.('taxReliefCategory', 'update', categoryId, {
              ...input,
              taxYear: selectedReliefYear,
              undoSnapshot: category,
            })
          }}
          onDeleteCategory={async categoryId => {
            if (!guardSensitive()) return
            if (selectedReliefYear === undefined) throw new Error('Choose a tax year first.')
            const category = optimisticReliefCategories.find(item => item.id === categoryId)
            queueMutation?.('taxReliefCategory', 'delete', categoryId, {
              name: category?.name,
              taxYear: selectedReliefYear,
              undoSnapshot: category,
            })
            clearReliefCategory(categoryId)
          }}
          activeSyncIds={activeSyncIds}
          deletingId={deletingId}
        />
      )}

      {/* Documents */}
      <section ref={documentsSectionRef} tabIndex={-1} aria-labelledby="vault-documents-heading" className="scroll-mt-20 outline-none">
        <SectionHeader
          title="Your documents"
          titleId="vault-documents-heading"
          meta={isInitialLoading
            ? <Skeleton className="h-5 w-12 rounded-full" />
            : <Badge>{totalCount} file{totalCount === 1 ? '' : 's'}</Badge>}
          className="mb-3"
        />

        {/* With no list to sit above, the filters still have to be there: they may be what to change. */}
        {loadError && documents.length === 0 && <div className="mb-3 flex items-center">{filters}</div>}

        {overviewError && <DocumentsLoadError title="Document overview unavailable" message={overviewError} isLoading={isTaxInsightsLoading} onRetry={() => void loadOverview(taxYear, usage === null && taxYear === undefined)} />}
        {loadError && <DocumentsLoadError message={loadError} isLoading={isLoading} onRetry={() => void loadDocuments()} />}

        <div className="relative" aria-busy={isLoading}>
          {isLoading && documents.length > 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <div className="inline-flex items-center gap-2 rounded-full bg-surface-2 px-3 py-2 text-label font-medium text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin text-accent-ink" aria-hidden="true" />
                Updating documents…
              </div>
            </div>
          )}
          <div className={isLoading && documents.length > 0 ? 'pointer-events-none opacity-55' : undefined}>
            {(!loadError || documents.length > 0) && <>
              <DocumentList
                documents={documents}
                isLoading={isLoading}
                isFiltered={isFiltered}
                sortOrder={sortOrder}
                onClearFilters={() => {
                  clearAllReliefCategories()
                  setTaxYear(undefined)
                }}
                onUpload={hideSensitive ? undefined : openUpload}
                filters={filters}
                activeFilters={<ActiveReliefFilters
                  reliefOptions={reliefOptions}
                  selectedReliefIds={selectedReliefCategories}
                  onClearReliefCategory={clearReliefCategory}
                  onClearAllReliefCategories={clearAllReliefCategories}
                />}
                setDocToDelete={setDocToDelete}
                selectedIds={selectedIds}
                toggleSelected={id => setSelectedIds(current => {
                  const next = new Set(current)
                  if (next.has(id)) next.delete(id)
                  else next.add(id)
                  return next
                })}
                onToggleSelectAll={toggleSelectAllVisible}
                onClearSelection={() => setSelectedIds(new Set())}
                allVisibleSelected={allVisibleSelected}
                someVisibleSelected={someVisibleSelected}
                isDownloadingSelected={isDownloadingSelection}
                onDownloadSelected={() => {
                  if (!guardSensitive()) return
                  const idsToDownload = [...selectedIds]
                  setIsDownloadingSelection(true)
                  void documentsApi.downloadSelectedDocumentArchive(idsToDownload)
                    .then(() => {
                      setSelectedIds(current => {
                        const next = new Set(current)
                        idsToDownload.forEach(id => next.delete(id))
                        return next
                      })
                      const copy = buildMutationSuccessToast({
                        entity: 'Documents',
                        action: 'Downloaded',
                        message: `${idsToDownload.length} document${idsToDownload.length === 1 ? '' : 's'} were downloaded.`,
                      })
                      showToast(copy.message, copy.title, copy.tone)
                    })
                    .catch(error => showToast(
                      getErrorMessage(error, 'The selected documents could not be downloaded.'),
                      'Download Failed',
                      'error',
                    ))
                    .finally(() => setIsDownloadingSelection(false))
                }}
                onDeleteSelected={() => {
                  if (!guardSensitive()) return
                  setIsBulkDeleteOpen(true)
                }}
                isDeletingSelected={isBulkDeleting}
                syncingDocumentIds={visibleSyncingDocumentIds}
                failedDocumentIds={failedDocumentIds}
                deletingDocumentIds={deletingDocumentIds}
                currency={currency}
                onReliefCategoryChange={(id, reliefCategory) => {
                  const document = documents.find(item => item.id === id)
                  if (!document || reliefCategory === (document.reliefCategory ?? '')) return
                  void queueDocumentUpdate(document, { reliefCategory })
                }}
                updateDocument={async (id, updates) => {
                  const document = documents.find(item => item.id === id)
                  if (document) await queueDocumentUpdate(document, updates)
                }}
                reliefCategoriesByTaxYear={reliefCategoriesByTaxYear}
                onNavigateToTransaction={onNavigateToTransaction}
              />

              <DocumentPagination
                page={page}
                pageSize={pageSize}
                totalCount={totalCount}
                totalPages={totalPages}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </>}
          </div>
        </div>
      </section>

      <DocumentUploadSheet
        isOpen={isUploadSheetOpen}
        onClose={() => setIsUploadSheetOpen(false)}
        currentYear={currentTaxYear}
        initialTaxYear={taxYear}
        onSuccess={() => {
          void loadDocuments(true)
          void loadOverview(taxYear)
        }}
        onReviewUploaded={(documentIds, uploadedTaxYear) => setReviewRequest({ documentIds, taxYear: uploadedTaxYear })}
        currency={currency}
      />

      <DocumentReviewSheet
        request={reviewRequest}
        onClose={() => setReviewRequest(null)}
        currency={currency}
        saveReview={queueDocumentUpdate}
      />

      <DocumentDeleteModals
        docToDelete={docToDelete}
        setDocToDelete={setDocToDelete}
        deletingDocumentId={deletingDocumentId}
        setDeletingDocumentId={setDeletingDocumentId}
        documents={documents}
        deleteDocument={deleteDocument}
        setSelectedIds={setSelectedIds}
        showToast={showToast}
        guardSensitive={guardSensitive}
        addDocumentIds={addDocumentIds}
        removeDocumentIds={removeDocumentIds}
        setDeletingDocumentIds={setDeletingDocumentIds}
        isBulkDeleteOpen={isBulkDeleteOpen}
        setIsBulkDeleteOpen={setIsBulkDeleteOpen}
        selectedIds={selectedIds}
        isBulkDeleting={isBulkDeleting}
        setIsBulkDeleting={setIsBulkDeleting}
        bulkDelete={bulkDelete}
      />
    </div>
  )
}
