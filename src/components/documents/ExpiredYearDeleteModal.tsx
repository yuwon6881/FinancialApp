import { useEffect, useState } from 'react'
import type { VaultDocument } from '../../types'
import { bulkDeleteDocuments, listAllDocumentsForTaxYear, type BulkDocumentDeleteResult } from '../../lib/api/documents'
import { getErrorMessage } from '../../lib/errors'
import { CustomConfirmModal } from '../ui/CustomConfirmModal'
import { formatBytes } from './view/formatters'

interface ExpiredYearDeleteModalProps {
  taxYear: number
  onClose: () => void
  onDeleted: (results: BulkDocumentDeleteResult[]) => void
}

/**
 * Clears out one tax year that is past its date. The documents are counted when this opens and
 * exactly those are deleted, so the number in front of the person is what the button acts on.
 */
export function ExpiredYearDeleteModal({ taxYear, onClose, onDeleted }: ExpiredYearDeleteModalProps) {
  const [documents, setDocuments] = useState<VaultDocument[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  useEffect(() => {
    let active = true
    void listAllDocumentsForTaxYear(taxYear)
      .then(items => { if (active) setDocuments(items.filter(document => document.taxYear === taxYear)) })
      .catch(err => { if (active) setError(getErrorMessage(err, `The ${taxYear} documents could not be loaded. Close this and try again.`)) })
    return () => { active = false }
  }, [taxYear])

  const count = documents?.length ?? 0
  const noun = `document${count === 1 ? '' : 's'}`
  const linkedCount = documents?.filter(document => document.transactionId).length ?? 0

  return (
    <CustomConfirmModal
      isOpen
      title={`Delete ${taxYear} documents`}
      message={
        <span className="block space-y-2">
          {documents === null && !error && <span role="status">Counting the {taxYear} documents…</span>}
          {documents !== null && (count === 0 ? `There is nothing left to delete for ${taxYear}.` : <>
            <span className="block">
              This permanently deletes {count} {noun} ({formatBytes(documents.reduce((total, document) => total + document.sizeBytes, 0))}) filed for {taxYear}. It cannot be undone.
            </span>
            {linkedCount > 0 && <span className="block">{linkedCount} of them {linkedCount === 1 ? 'is' : 'are'} attached to transactions. The transactions stay.</span>}
            <span className="block">If you filed {taxYear} late, or it is still under review, keep them longer.</span>
          </>)}
          {error && <span role="alert" className="block font-semibold text-destructive">{error}</span>}
        </span>
      }
      confirmText={count > 0 ? `Delete ${count} ${noun}` : 'Delete'}
      confirmDisabled={count === 0}
      isConfirming={isDeleting}
      confirmingText="Deleting…"
      variant="danger"
      onConfirm={async () => {
        if (!documents || count === 0) return
        setIsDeleting(true)
        setError(null)
        try {
          onDeleted(await bulkDeleteDocuments(documents.map(document => document.id)))
        } catch (err) {
          setError(getErrorMessage(err, `The ${taxYear} documents could not be deleted.`))
          setIsDeleting(false)
        }
      }}
      onCancel={onClose}
    />
  )
}
