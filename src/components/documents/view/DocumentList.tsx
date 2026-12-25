import { Checkbox } from '../../ui/Checkbox'
import { useState, type ReactNode } from 'react'
import { Download, FolderInput, Trash2 } from 'lucide-react'
import type { TaxReliefCategoryDefinition, VaultDocument } from '../../../types'
import { useAppPrefs, useAppUi } from '../../../contexts/AppContext'
import { Skeleton } from '../../ui/Skeleton'
import { formatBytes, formatDate, formatFileKind, unknownReliefOption } from './formatters'
import { CustomSelect } from '../../ui/CustomSelect'
import { Button } from '../../ui/Button'
import { SelectionToolbar } from '../../ui/SelectionToolbar'
import { DataTable, DataTableBody, DataTableHeader, DataTableHeaderCell } from '../../ui/DataTable'
import { DocumentPreviewSheet } from './DocumentPreviewSheet'
import { RowSyncStatus } from '../../ui/RowSyncBadge'
import { DocumentCard } from './DocumentCard'
import { DocumentActions, DocumentTypeIcon, EmptyState, LinkedTransactionTag, type UpdateDocumentFn } from './documentRowParts'
import { DocumentAmountEditor } from './DocumentAmountEditor'
import { DOCUMENT_BULK_LIMIT } from '../../../lib/api/documents'
import { useIsDenseContent } from '../../../lib/breakpoints'
import { cn } from '../../../lib/utils'
import { panelClass } from '../../ui/panelStyles'
import type { DocumentSort } from '../../../lib/documentOrdering'

interface DocumentListProps {
  documents: VaultDocument[]
  isLoading: boolean
  setDocToDelete: (id: number) => void
  selectedIds: Set<number>
  toggleSelected: (id: number) => void
  onToggleSelectAll: () => void
  allVisibleSelected: boolean
  someVisibleSelected: boolean
  isDownloadingSelected: boolean
  onDownloadSelected: () => void
  onDeleteSelected: () => void
  isDeletingSelected?: boolean
  /** Opens the one-step move of everything selected to another relief. */
  onMoveSelected?: () => void
  currency: string
  syncingDocumentIds?: ReadonlySet<number>
  failedDocumentIds?: ReadonlySet<number>
  deletingDocumentIds?: ReadonlySet<number>
  updateDocument: UpdateDocumentFn
  reliefCategoriesByTaxYear: Readonly<Record<number, TaxReliefCategoryDefinition[]>>
  /** Saves at once, through the outbox and with Undo; there is no staged "Save categories" step. */
  onReliefCategoryChange: (id: number, reliefCategory: string) => void
  onNavigateToTransaction?: (transactionId: string) => Promise<void> | void
  /** Drops every selection, so leaving selection mode leaves nothing selected behind it. */
  onClearSelection?: () => void
  isFiltered?: boolean
  /** Rows are grouped under month headings only while the list is in upload-date order. */
  sortOrder?: DocumentSort
  onClearFilters?: () => void
  onUpload?: () => void
  /** The filter and sort, which share the row above the documents with Select. */
  filters?: ReactNode
  /** What is filtering now, directly beneath that row. */
  activeFilters?: ReactNode
}

interface MonthGroup {
  key: string
  label: string
  documents: VaultDocument[]
}

/** Consecutive documents uploaded in the same month; the list arrives already sorted by date. */
function groupByMonth(documents: VaultDocument[]): MonthGroup[] {
  const groups: MonthGroup[] = []
  for (const document of documents) {
    const date = new Date(document.uploadedAt)
    const key = Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${date.getMonth()}`
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.documents.push(document)
      continue
    }
    groups.push({
      key,
      label: key === 'unknown' ? 'Undated' : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      documents: [document],
    })
  }
  return groups
}

export function DocumentList({
  documents,
  isLoading,
  setDocToDelete,
  selectedIds,
  toggleSelected,
  onToggleSelectAll,
  allVisibleSelected,
  someVisibleSelected,
  isDownloadingSelected,
  onDownloadSelected,
  onDeleteSelected,
  isDeletingSelected = false,
  onMoveSelected,
  currency,
  syncingDocumentIds = new Set<number>(),
  failedDocumentIds = new Set<number>(),
  deletingDocumentIds = new Set<number>(),
  updateDocument,
  reliefCategoriesByTaxYear,
  onReliefCategoryChange,
  onNavigateToTransaction,
  onClearSelection,
  isFiltered = false,
  sortOrder = 'uploaded-desc',
  onClearFilters,
  onUpload,
  filters,
  activeFilters,
}: DocumentListProps) {
  const { showToast } = useAppUi()
  const { hideSensitive } = useAppPrefs()
  const showDenseTable = useIsDenseContent()
  const [previewDocument, setPreviewDocument] = useState<VaultDocument | null>(null)
  const [openingTransactionId, setOpeningTransactionId] = useState<string | null>(null)
  const hasSelection = selectedIds.size > 0
  const [selectionRequested, setSelectionRequested] = useState(false)
  const isSelecting = selectionRequested || hasSelection
  const leaveSelectionMode = () => {
    setSelectionRequested(false)
    onClearSelection?.()
  }
  const exceedsSelectionLimit = selectedIds.size > DOCUMENT_BULK_LIMIT
  const downloadFailed = () =>
    showToast('The document could not be downloaded.', 'Download Failed', 'error')
  const openLinkedTransaction = async (transactionId: string) => {
    if (!onNavigateToTransaction) return
    setOpeningTransactionId(transactionId)
    try {
      await onNavigateToTransaction(transactionId)
    } finally {
      setOpeningTransactionId(current => current === transactionId ? null : current)

    }
  }
  const onOpenLinkedTransaction = onNavigateToTransaction
    ? (transactionId: string) => void openLinkedTransaction(transactionId)
    : undefined

  const isGroupedByMonth = sortOrder === 'uploaded-desc' || sortOrder === 'uploaded-asc'
  const groups: MonthGroup[] = isGroupedByMonth
    ? groupByMonth(documents)
    : [{ key: 'all', label: '', documents }]
  const emptyState = <EmptyState isFiltered={isFiltered} onClearFilters={onClearFilters} onUpload={onUpload} />
  // Nothing to select on an empty page, so without filters to hold the row would only be a count of
  // zero and a dead Select button above the empty state.
  const showToolbar = Boolean(filters) || documents.length > 0 || isLoading || selectedIds.size > 0

  const renderRow = (document: VaultDocument) => (
    <DocumentCard
      key={document.id}
      document={document}
      isSelected={selectedIds.has(document.id)}
      isSyncing={syncingDocumentIds.has(document.id)}
      isFailed={failedDocumentIds.has(document.id)}
      isDeleting={deletingDocumentIds.has(document.id)}
      isSelecting={isSelecting}
      reliefCategories={reliefCategoriesByTaxYear[document.taxYear] ?? []}
      areReliefCategoriesKnown={reliefCategoriesByTaxYear[document.taxYear] !== undefined}
      openingTransactionId={openingTransactionId}
      currency={currency}
      dateStyle={isGroupedByMonth ? 'day' : 'full'}
      toggleSelected={toggleSelected}
      setDocToDelete={setDocToDelete}
      downloadFailed={downloadFailed}
      onPreview={setPreviewDocument}
      onReliefCategoryChange={onReliefCategoryChange}
      onOpenLinkedTransaction={onOpenLinkedTransaction}
      updateDocument={updateDocument}
    />
  )

  return (
    <>
      {showToolbar && <SelectionToolbar
        testId="document-selection-toolbar"
        actionsTestId="document-selection-actions"
        itemCount={documents.length}
        selectedCount={selectedIds.size}
        selectionLimit={DOCUMENT_BULK_LIMIT}
        allVisibleSelected={allVisibleSelected}
        someVisibleSelected={someVisibleSelected}
        isSelecting={isSelecting}
        onStartSelection={() => setSelectionRequested(true)}
        onToggleSelectAll={onToggleSelectAll}
        onLeaveSelection={leaveSelectionMode}
        disabled={hideSensitive}
        idle={filters}
        itemLabel="documents"
        actions={hasSelection && <>
          {onMoveSelected && <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={hideSensitive || isDeletingSelected || exceedsSelectionLimit}
            onClick={onMoveSelected}
            aria-label="Move selected documents to another relief"
            title="Move selected"
            className="size-11 shrink-0 bg-card hover:bg-card p-0 sm:size-auto sm:px-3"
          >
            <FolderInput className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Move</span>
          </Button>}
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={hideSensitive || isDownloadingSelected || exceedsSelectionLimit}
            onClick={onDownloadSelected}
            aria-label={isDownloadingSelected ? 'Preparing selected document download' : 'Download selected documents'}
            title="Download selected"
            className="size-11 shrink-0 bg-card hover:bg-card p-0 sm:size-auto sm:px-3"
          >
            <Download className={`size-3.5 ${isDownloadingSelected ? 'animate-pulse' : ''}`} aria-hidden="true" />
            <span className="hidden sm:inline">{isDownloadingSelected ? 'Preparing…' : 'Download'}</span>
          </Button>
          <Button
            variant="destructive"
            size="sm"
            type="button"
            disabled={hideSensitive || isDeletingSelected || exceedsSelectionLimit}
            onClick={onDeleteSelected}
            aria-busy={isDeletingSelected}
            aria-label="Delete selected documents"
            title="Delete selected"
            className="size-11 shrink-0 p-0 sm:size-auto sm:px-3"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{isDeletingSelected ? 'Deleting…' : 'Delete'}</span>
          </Button>
        </>}
      />}
      {activeFilters}
      {/* Below the toolbar, never inside it: that row is a fixed one-row grid, and a second line in
          it changes the list's position the moment a box is ticked. The buttons above are disabled
          at this point, and a disabled button with no stated reason reads as broken. */}
      {exceedsSelectionLimit && (
        <p role="alert" className="mb-3 rounded-control bg-amber-500/10 px-3 py-2 text-caption font-medium text-amber-700 dark:text-amber-300">
          You have {selectedIds.size} files picked, and these buttons work on up to {DOCUMENT_BULK_LIMIT} at a time.
          Untick {selectedIds.size - DOCUMENT_BULK_LIMIT} to carry on, or do it in two goes.
        </p>
      )}
      <div data-testid="document-results">
        {/* An empty page is the same panel at every width: a table header over nothing reads as broken. */}
        {!showDenseTable || (!isLoading && documents.length === 0) ? (
          isLoading && documents.length === 0 ? (
            <div className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden p-0')}>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
                  <Skeleton className="size-10 shrink-0 rounded-control" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-3.5 w-3/5" />
                    <Skeleton className="h-3 w-2/5" />
                  </div>
                  <Skeleton className="h-3.5 w-16" />
                </div>
              ))}
            </div>
          ) : documents.length === 0 ? (
            <div className={cn(panelClass, 'overflow-hidden p-0')}>{emptyState}</div>
          ) : (
            // Grouped by upload month, the way the ledger groups by day: a heading on the canvas and
            // the month's rows in one panel beneath it.
            <div className="space-y-4">
              {groups.map(group => (
                <section key={group.key} aria-label={group.label || 'Documents'}>
                  {group.label && (
                    <h3 className="mb-1.5 flex items-baseline justify-between gap-3 px-1 text-label font-semibold text-foreground">
                      {group.label}
                      <span className="text-caption font-normal text-muted-foreground tabular-nums">
                        {group.documents.length} file{group.documents.length === 1 ? '' : 's'}
                      </span>
                    </h3>
                  )}
                  <div className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden p-0')}>
                    {group.documents.map(renderRow)}
                  </div>
                </section>
              ))}
            </div>
          )
        ) : (
        <div className="w-full">
          {/* Fixed columns, so a long file name truncates instead of pushing the actions off the
              table's edge into a horizontal scroll. */}
          <DataTable tableClassName="table-fixed">
            <colgroup>
              {isSelecting && <col className="w-12" />}
              <col />
              <col className="w-48" />
              <col className="w-56" />
              <col className="w-36" />
              <col className="w-44" />
            </colgroup>
            <DataTableHeader>
              {isSelecting && <DataTableHeaderCell className="w-8"><span className="sr-only">Select</span></DataTableHeaderCell>}
              <DataTableHeaderCell>Document</DataTableHeaderCell>
              <DataTableHeaderCell>Tax relief</DataTableHeaderCell>
              <DataTableHeaderCell>Amount</DataTableHeaderCell>
              <DataTableHeaderCell>Uploaded</DataTableHeaderCell>
              <DataTableHeaderCell className="text-right">Actions</DataTableHeaderCell>
            </DataTableHeader>
            <DataTableBody>
              {isLoading && documents.length === 0 ? (
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={index}>
                    {isSelecting && <td className="px-3 py-3"><Skeleton className="size-4" /></td>}
                    <td className="px-3 py-3"><div className="flex items-center gap-3"><Skeleton className="size-10 rounded-control" /><div className="space-y-1.5"><Skeleton className="h-4 w-56" /><Skeleton className="h-3 w-36" /></div></div></td>
                    <td className="px-3 py-3"><Skeleton className="h-9 w-44" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-4 w-20" /></td>
                    <td className="px-3 py-3"><Skeleton className="h-4 w-24" /></td>
                    <td className="px-3 py-3"><Skeleton className="ml-auto h-8 w-36" /></td>
                  </tr>
                ))
              ) : documents.length === 0 ? (
                <tr><td colSpan={isSelecting ? 6 : 5}>{emptyState}</td></tr>
              ) : documents.map(document => {
                const documentReliefCategories = reliefCategoriesByTaxYear[document.taxYear]
                // Absent, not empty: this year's categories have not arrived yet. A select whose
                // value matches none of its options renders blank, which read as "no category"
                // for a document that has one.
                const areReliefCategoriesKnown = documentReliefCategories !== undefined
                const isDeleting = deletingDocumentIds.has(document.id)
                const isSyncing = syncingDocumentIds.has(document.id)
                const isBusy = isDeleting || isSyncing
                const reliefId = document.reliefCategory ?? ''
                const needsReview = document.amountStatus === 'NeedsReview'
                return (
                  <tr key={document.id} className={cn('transition-colors hover:bg-muted/40', needsReview && 'bg-amber-500/4')} aria-busy={isBusy}>
                    {isSelecting && <td className="px-3 py-2.5"><Checkbox disabled={hideSensitive || isBusy} checked={selectedIds.has(document.id)} onChange={() => toggleSelected(document.id)} aria-label={`Select ${document.originalFileName}`} className="size-4 accent-primary" /></td>}
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-control bg-surface-2 text-muted-foreground dark:bg-surface-3">
                          <DocumentTypeIcon contentType={document.contentType} className="size-4.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <p className="truncate font-semibold text-foreground" title={document.originalFileName}>
                              {document.originalFileName}
                            </p>
                            <RowSyncStatus isDeleting={isDeleting} isSyncing={isSyncing} isFailed={failedDocumentIds.has(document.id)} isPending={document.isPendingSync} entityLabel="document" />
                          </div>
                          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 whitespace-nowrap text-caption text-muted-foreground tabular-nums">
                            <span className="truncate">{formatFileKind(document.contentType)} · {formatBytes(document.sizeBytes)} · YA {document.taxYear}</span>
                            {document.transactionId && <><span aria-hidden="true">·</span><LinkedTransactionTag /></>}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {areReliefCategoriesKnown ? (
                        <CustomSelect
                          disabled={hideSensitive || isBusy}
                          value={reliefId}
                          onChange={value => onReliefCategoryChange(document.id, String(value))}
                          options={[
                            ...(reliefId ? [] : [{ value: '', label: 'Choose tax relief category', disabled: true }]),
                            ...unknownReliefOption(reliefId, documentReliefCategories),
                            ...documentReliefCategories.map(category => ({ value: category.id, label: category.name })),
                          ]}
                          ariaLabel={`Tax relief category for ${document.originalFileName}`}
                          controlSize="sm"
                          className="w-full"
                        />
                      ) : (
                        <Skeleton className="h-9 w-full" />
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <DocumentAmountEditor document={document} updateDocument={updateDocument} currency={currency} disabled={isBusy} layout="inline" />
                    </td>
                    <td className="px-3 py-2.5 text-muted-foreground">
                      <div className="whitespace-nowrap text-foreground">{formatDate(document.uploadedAt)}</div>
                      <div className="whitespace-nowrap text-caption">Keep until {formatDate(document.retentionUntil)}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <DocumentActions
                        document={document}
                        setDocToDelete={setDocToDelete}
                        downloadFailed={downloadFailed}
                        onPreview={setPreviewDocument}
                        disabled={isBusy}
                        openingTransactionId={openingTransactionId}
                        onOpenLinkedTransaction={onOpenLinkedTransaction}
                      />
                    </td>
                  </tr>
                )
              })}
            </DataTableBody>
          </DataTable>
        </div>
        )}
        <DocumentPreviewSheet document={previewDocument} onClose={() => setPreviewDocument(null)} />
      </div>
    </>
  )
}
