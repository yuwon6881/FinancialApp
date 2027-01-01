import { CustomSelect } from './ui/CustomSelect'
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Download, Loader2, UploadCloud } from 'lucide-react'
import { VaultRetentionNotice } from './documents/VaultRetentionNotice'
import { useDocumentsView } from './documents/view/useDocumentsView'
import { ActiveReliefFilters, DocumentFilterBar } from './documents/view/DocumentFilterBar'
import { StorageUsageMeter } from './documents/view/StorageUsageMeter'
import { DocumentList } from './documents/view/DocumentList'
import { DocumentPagination } from './documents/view/DocumentPagination'
import { DocumentsLoadError } from './documents/view/DocumentsLoadError'
import { DocumentReviewSheet, type DocumentReviewRequest } from './documents/view/DocumentReviewSheet'
import type { UpdateDocumentFn } from './documents/view/documentRowParts'
import type { TaxReliefCategoryDefinition, TaxReliefSharedCap, VaultDocument } from '../types'
import { useAppPrefs, useAppSync, useAppUi } from '../contexts/AppContext'
import { TaxReliefOverview } from './documents/view/TaxReliefOverview'
import { DocumentDeleteModals } from './documents/view/DocumentDeleteModals'
import * as documentsApi from '../lib/api/documents'
import { getErrorMessage } from '../lib/errors'
import { buildMutationSuccessToast } from '../lib/mutationToast'
import { Button } from './ui/Button'
import { Skeleton } from './ui/Skeleton'
import { VaultBodySkeleton } from './ui/skeletons/WealthPageSkeletons'
import { applyOpsToList, createFinalId } from '../lib/outbox'
import { motionSafeScrollBehavior } from '../lib/motionPreference'
import { updateAppSearch } from '../lib/appLocation'
import { useAppLocationKey } from '../lib/useAppLocationKey'
import { useOptimisticList } from '../lib/useOptimisticList'
import { sharedCapOf } from '../lib/taxReliefTotals'
import { Badge } from './ui/Badge'
import { SectionHeader } from './ui/SectionHeader'
import { lazyScreen } from '../lib/lazyScreen'
import { MissingSheet } from './MissingScreen'

// Only the server can carry these out, so they are fetched rather than installed for offline use.
const loadUploadSheet = () => import('./documents/DocumentUploadSheet').then(module => ({ default: module.DocumentUploadSheet }))
const loadMoveSheet = () => import('./documents/view/DocumentMoveSheet').then(module => ({ default: module.DocumentMoveSheet }))
const loadExpiredYearModal = () => import('./documents/ExpiredYearDeleteModal').then(module => ({ default: module.ExpiredYearDeleteModal }))
const DocumentPreviewSheet = lazyScreen(() => import('./documents/view/DocumentPreviewSheet').then(module => ({ default: module.DocumentPreviewSheet })), MissingSheet)
const DocumentUploadSheet = lazyScreen(loadUploadSheet, MissingSheet)
const DocumentMoveSheet = lazyScreen(loadMoveSheet, MissingSheet)
const ExpiredYearDeleteModal = lazyScreen(loadExpiredYearModal, MissingSheet)

const NO_SHARED_CAPS: TaxReliefSharedCap[] = []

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
    refreshReliefCategories,
    deleteDocument,
    bulkUpdateDocumentCategories,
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
  const [isMoveOpen, setIsMoveOpen] = useState(false)
  const [expiredYearToDelete, setExpiredYearToDelete] = useState<number | null>(null)
  const [downloadingYear, setDownloadingYear] = useState<number | null>(null)
  // Everything listed so far: a selection can reach across pages, and moving it needs each
  // document's year and where it was before.
  const [seenDocuments, setSeenDocuments] = useState<ReadonlyMap<number, VaultDocument>>(new Map())
  const hideSensitiveRef = useRef(hideSensitive)
  useLayoutEffect(() => { hideSensitiveRef.current = hideSensitive })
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
  useEffect(() => {
    setSeenDocuments(current => new Map([...current, ...serverDocuments.map(document => [document.id, document] as const)]))
  }, [serverDocuments])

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
  // Reliefs and the caps they share: both belong to a tax year, and either one changes its totals.
  const allTaxReliefOperations = useMemo(() => operations.filter(operation =>
    operation.entity === 'taxReliefCategory' || operation.entity === 'taxReliefSharedCap'), [operations])
  const taxReliefOperations = useMemo(() => allTaxReliefOperations.filter(operation =>
    operation.payload?.taxYear === selectedReliefYear,
  ), [allTaxReliefOperations, selectedReliefYear])
  const optimisticReliefCategories = useOptimisticList(reliefCategories, taxReliefOperations, 'taxReliefCategory')
  const optimisticSharedCaps = useOptimisticList(sharedCaps ?? NO_SHARED_CAPS, taxReliefOperations, 'taxReliefSharedCap')
  // The pickers offer what the tracker shows: a relief added or renamed a moment ago included, one
  // being deleted left out.
  const pickableReliefsByTaxYear = useMemo(() => Object.fromEntries(
    Object.entries(reliefCategoriesByTaxYear).map(([year, categories]) => [year, applyOpsToList(
      categories,
      allTaxReliefOperations.filter(operation => operation.payload?.taxYear === Number(year)),
      'taxReliefCategory',
    ).filter(category => !category.isPendingDelete)]),
  ), [allTaxReliefOperations, reliefCategoriesByTaxYear])

  useEffect(() => {
    const newlyCompleted = allTaxReliefOperations.filter(operation =>
      operation.isCompleted && !refreshedCategoryOpsRef.current.has(operation.id),
    )
    if (newlyCompleted.length === 0) return
    newlyCompleted.forEach(operation => refreshedCategoryOpsRef.current.add(operation.id))
    void loadOverview(taxYear)
    refreshReliefCategories()
  }, [allTaxReliefOperations, loadOverview, refreshReliefCategories, taxYear])

  useEffect(() => {
    const newlyCompleted = vaultDocumentOperations.filter(operation =>
      operation.isCompleted && !refreshedDocumentOpsRef.current.has(operation.id),
    )
    if (newlyCompleted.length === 0) return
    newlyCompleted.forEach(operation => refreshedDocumentOpsRef.current.add(operation.id))
    void loadDocuments()
    void loadOverview(taxYear)
  }, [loadDocuments, loadOverview, taxYear, vaultDocumentOperations])

  // A link from search names one document: its year is shown, and it is opened over the list. Taken
  // out of the address once answered, or coming back to this page would open it again.
  const [linkedDocument, setLinkedDocument] = useState<VaultDocument | null>(null)
  // Stays once used, so the sheet can be seen closing.
  const [hasLinkedDocument, setHasLinkedDocument] = useState(false)
  if (linkedDocument && !hasLinkedDocument) setHasLinkedDocument(true)
  const locationKey = useAppLocationKey()
  useEffect(() => {
    if (!hasLoadedYears) return
    const link = new URLSearchParams(window.location.search)
    const [id, year] = [Number(link.get('document')), Number(link.get('documentYear'))]
    if (!id || !year) return
    updateAppSearch({ document: null, documentYear: null })
    setTaxYear(year)
    // Its file stays closed in sensitive mode, as every other way to open one does.
    if (hideSensitiveRef.current) return
    void documentsApi.listAllDocumentsForTaxYear(year).then(listed => {
      const document = listed.find(item => item.id === id)
      if (document) setLinkedDocument(document)
      else showToast('It may have been deleted or moved to another year.', 'Document Not Found', 'warning')
    }, () => showToast('The document could not be opened. Check your connection and try again.', 'Could Not Open', 'error'))
  }, [hasLoadedYears, locationKey, setTaxYear, showToast])

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const visibleById = new Map(documents.map(document => [document.id, document]))
  const selectedDocuments = [...selectedIds].flatMap(id => visibleById.get(id) ?? seenDocuments.get(id) ?? [])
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
    setIsMoveOpen(false)
    setExpiredYearToDelete(null)
  }, [hideSensitive])

  const moveSelected = async (relief: TaxReliefCategoryDefinition) => {
    const moved = selectedDocuments.filter(document => document.reliefCategory !== relief.id)
    if (moved.length === 0) {
      setIsMoveOpen(false)
      showToast(`They are already filed under ${relief.name}.`, 'Nothing to Move', 'info')
      return
    }
    try {
      const results = await bulkUpdateDocumentCategories(moved.map(document => ({ id: document.id, reliefCategory: relief.id })))
      const failed = results.filter(result => !result.updated)
      setIsMoveOpen(false)
      setSelectedIds(new Set(failed.map(result => result.id)))
      const movedCount = results.length - failed.length
      const message = `${movedCount} document${movedCount === 1 ? '' : 's'} moved to ${relief.name}.`
      if (failed.length > 0) {
        const reason = failed.find(result => result.message)?.message
        showToast(`${message} ${failed.length} could not be moved and remain selected.${reason ? ` ${reason}` : ''}`, 'Documents Partly Moved', 'error')
        return
      }
      // One with no relief before has nothing to go back to, so the batch cannot be taken back whole.
      const previous = moved.flatMap(document => document.reliefCategory ? [{ id: document.id, reliefCategory: document.reliefCategory }] : [])
      showToast(message, 'Documents Moved', 'success', previous.length === moved.length ? {
        label: 'Undo',
        onAction: () => {
          void bulkUpdateDocumentCategories(previous)
            .then(undone => {
              const kept = undone.filter(result => !result.updated).length
              if (kept > 0) showToast(`${kept} document${kept === 1 ? '' : 's'} could not be moved back.`, 'Undo Incomplete', 'error')
              else showToast(`${undone.length} document${undone.length === 1 ? '' : 's'} moved back.`, 'Move Undone', 'success')
            })
            .catch(error => showToast(getErrorMessage(error, 'The documents could not be moved back.'), 'Undo Failed', 'error'))
        },
      } : undefined)
    } catch (error) {
      showToast(getErrorMessage(error, 'The selected documents could not be moved.'), 'Move Failed', 'error')
    }
  }

  // Fetched before it opens: offline, a tap says why nothing happens instead of failing the page.
  const openOnlineStep = (load: () => Promise<unknown>, open: () => void) => {
    if (!guardSensitive()) return
    void load().then(open, () =>
      showToast('This needs a live connection. Try again once you are back online.', 'Available online only', 'warning'))
  }
  const openUpload = () => openOnlineStep(loadUploadSheet, () => setIsUploadSheetOpen(true))
  const downloadLabel = isDownloadingArchive ? 'Preparing ZIP…' : taxYear ? `Download ${taxYear}` : 'Download all'
  const yearOptions = [
    { value: 'all', label: 'All years' },
    ...Array.from(new Set([...availableYears, ...Array.from({ length: 8 }, (_, index) => currentTaxYear - index), ...(maxConfigurableTaxYear ? [maxConfigurableTaxYear] : [])]))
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
  const reliefOptions = optimisticReliefCategories.filter(category => !category.isPendingDelete).map(category => ({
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

      <VaultRetentionNotice
        review={retentionReview}
        cleanUp={{
          onReviewYear: year => {
            setTaxYear(year)
            documentsSectionRef.current?.scrollIntoView?.({ behavior: motionSafeScrollBehavior(), block: 'start' })
          },
          onDownloadYear: year => {
            if (!guardSensitive()) return
            setDownloadingYear(year)
            void documentsApi.downloadDocumentArchive(year)
              .catch(error => showToast(getErrorMessage(error, 'The ZIP archive could not be prepared.'), 'Download Failed', 'error'))
              .finally(() => setDownloadingYear(null))
          },
          onDeleteYear: year => openOnlineStep(loadExpiredYearModal, () => setExpiredYearToDelete(year)),
          downloadingYear,
          disabled: hideSensitive,
        }}
      />

      {/* Always shown once a year is known, even for an empty vault: an upload needs a relief
          category, and Manage limits here is where the first one is set up. While another year's
          reliefs load, the line holds its place so the documents below it do not move. */}
      {(reliefTaxYear === selectedReliefYear || isTaxInsightsLoading) && (
        <TaxReliefOverview key={selectedReliefYear} currentYear={currentTaxYear}
          maxConfigurableYear={maxConfigurableTaxYear}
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
              // Undo adds the relief again, and that has to put it back under the cap it shared.
              undoSnapshot: category && { ...category, sharedCapId: sharedCapOf(category, optimisticSharedCaps)?.id },
            })
            clearReliefCategory(categoryId)
          }}
          sharedCaps={sharedCaps && (reliefTaxYear === selectedReliefYear ? optimisticSharedCaps : NO_SHARED_CAPS)}
          onSaveSharedCap={async (capId, input) => {
            if (!guardSensitive()) return
            queueMutation?.('taxReliefSharedCap', capId ? 'update' : 'add', capId ?? createFinalId('taxReliefSharedCap'), {
              ...input,
              taxYear: selectedReliefYear,
              undoSnapshot: optimisticSharedCaps.find(cap => cap.id === capId),
            })
          }}
          onDeleteSharedCap={async capId => {
            if (!guardSensitive()) return
            const cap = optimisticSharedCaps.find(item => item.id === capId)
            queueMutation?.('taxReliefSharedCap', 'delete', capId, {
              name: cap?.name,
              taxYear: selectedReliefYear,
              undoSnapshot: cap,
            })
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
                onMoveSelected={() => openOnlineStep(loadMoveSheet, () => setIsMoveOpen(true))}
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
                reliefCategoriesByTaxYear={pickableReliefsByTaxYear}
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

      <Suspense fallback={null}>
      {isUploadSheetOpen && <DocumentUploadSheet
        isOpen
        onClose={() => setIsUploadSheetOpen(false)}
        currentYear={currentTaxYear}
        initialTaxYear={taxYear}
        onSuccess={() => {
          void loadDocuments(true)
          void loadOverview(taxYear)
        }}
        onReviewUploaded={(documentIds, uploadedTaxYear) => {
          // Amounts may have been hidden while the files were uploading.
          if (!hideSensitiveRef.current) setReviewRequest({ documentIds, taxYear: uploadedTaxYear })
        }}
        onUploadUndone={undoneIds => setReviewRequest(current =>
          current?.documentIds?.some(id => undoneIds.includes(id)) ? null : current)}
        currency={currency}
      />}
      </Suspense>

      <DocumentReviewSheet
        request={reviewRequest}
        onClose={() => setReviewRequest(null)}
        currency={currency}
        operations={vaultDocumentOperations}
        saveReview={queueDocumentUpdate}
      />

      <Suspense fallback={null}>
      {isMoveOpen && selectedDocuments.length > 0 && (
        <DocumentMoveSheet
          documents={selectedDocuments}
          reliefCategoriesByTaxYear={pickableReliefsByTaxYear}
          onClose={() => setIsMoveOpen(false)}
          onMove={moveSelected}
        />
      )}

      {expiredYearToDelete !== null && (
        <ExpiredYearDeleteModal
          key={expiredYearToDelete}
          taxYear={expiredYearToDelete}
          onClose={() => setExpiredYearToDelete(null)}
          onDeleted={results => {
            const failed = results.filter(result => !result.deleted)
            const deletedCount = results.length - failed.length
            showToast(
              failed.length === 0
                ? `${deletedCount} document${deletedCount === 1 ? '' : 's'} from ${expiredYearToDelete} were deleted.`
                : `${deletedCount} deleted; ${failed.length} could not be deleted and are still in the Vault.`,
              failed.length === 0 ? 'Documents Deleted' : 'Documents Partially Deleted',
              failed.length === 0 ? 'success' : 'error',
            )
            setExpiredYearToDelete(null)
            if (taxYear === expiredYearToDelete && failed.length === 0) setTaxYear(undefined)
            else void loadDocuments(true)
            void loadOverview(taxYear === expiredYearToDelete && failed.length === 0 ? undefined : taxYear)
          }}
        />
      )}
      </Suspense>

      {hasLinkedDocument && (
        <Suspense fallback={null}>
          <DocumentPreviewSheet document={linkedDocument} onClose={() => setLinkedDocument(null)} />
        </Suspense>
      )}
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
