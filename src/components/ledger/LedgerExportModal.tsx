import { Download } from 'lucide-react'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { ModalActions } from '../ui/ModalActions'

interface LedgerExportModalProps {
  isOpen: boolean
  exportIsFetching: boolean
  onClose: () => void
  onExportPage: () => void
  onExportAll: () => void
  fullExportDisabled?: boolean
  fullExportDisabledReason?: string | null
  pageExportUnavailable?: boolean
  /** The period on screen, e.g. "current cycle" or "last 3 cycles". */
  scopeLabel?: string
  /** Rows the current page shows. */
  pageCount?: number
  /** Rows the whole matching result holds; absent while it is still unknown. */
  totalCount?: number | null
  /** Whether a search or filter narrows the result. */
  filtered?: boolean
}

const rowsLabel = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}`

// The "Export Ledger CSV" bottom sheet. All the export logic (page vs. full
// result, server-side download) stays in LedgerView; this is purely the modal.
export function LedgerExportModal({
  isOpen,
  exportIsFetching,
  onClose,
  onExportPage,
  onExportAll,
  fullExportDisabled = false,
  fullExportDisabledReason,
  pageExportUnavailable = false,
  scopeLabel,
  pageCount,
  totalCount,
  filtered = false,
}: LedgerExportModalProps) {
  const noMatchingRows = totalCount === 0
  const pageExportDisabled = exportIsFetching || pageExportUnavailable || noMatchingRows || pageCount === 0
  const entireExportDisabled = exportIsFetching || fullExportDisabled || noMatchingRows
  const disabledReason = fullExportDisabledReason
    ?? (fullExportDisabled ? 'Full export becomes available after matching transactions finish syncing.' : null)

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClassName="max-w-md"
      title={
        <span className="flex items-center gap-2 text-foreground">
          <span className="grid size-8 place-items-center rounded-full bg-primary/10 text-accent-ink">
            <Download className="size-4" aria-hidden="true" />
          </span>
          <span>Export Ledger CSV</span>
        </span>
      }
      footer={
        <ModalActions>
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={exportIsFetching}
          >
            Cancel
          </Button>
          <Button
            variant="secondary"
            onClick={onExportPage}
            disabled={pageExportDisabled}
          >
            Export This Page
          </Button>
          <Button
            variant="primary"
            onClick={onExportAll}
            disabled={entireExportDisabled}
            loading={exportIsFetching}
            loadingLabel="Exporting..."
          >
            Export Entire Result
          </Button>
        </ModalActions>
      }
    >
      <div className="space-y-3 text-label leading-relaxed text-muted-foreground">
        {scopeLabel && (
          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-label">
            <dt>Showing</dt>
            <dd className="min-w-0 text-right text-foreground first-letter:uppercase">
              {scopeLabel}{filtered ? ', filtered' : ''}
            </dd>
            {!pageExportUnavailable && pageCount !== undefined && (
              <>
                <dt>This page</dt>
                <dd className="min-w-0 text-right text-foreground tabular-nums">{rowsLabel(pageCount)}</dd>
              </>
            )}
            {totalCount != null && (
              <>
                <dt>Entire result</dt>
                <dd className="min-w-0 text-right text-foreground tabular-nums">{rowsLabel(totalCount)}</dd>
              </>
            )}
          </dl>
        )}
        {noMatchingRows && (
          <p className="text-caption text-muted-foreground">
            No transactions match the current view.
          </p>
        )}
        {pageExportUnavailable && !noMatchingRows && (
          <p className="text-caption text-muted-foreground">
            This page can be exported after its saved transactions load.
          </p>
        )}
        {disabledReason && !noMatchingRows && (
          <p className="text-caption font-medium text-orange-500">
            {disabledReason}
          </p>
        )}
      </div>
    </BottomSheet>
  )
}
