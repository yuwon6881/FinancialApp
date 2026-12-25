import type { PendingVaultDocument, TransactionDocumentChanges } from '../types'
import { getErrorMessage, getStatus } from './errors'

/**
 * Sends the files and detaches staged on a transaction once that transaction is saved.
 *
 * The file on this device can be the only copy there is, so it leaves only when the server has it.
 * Whatever could not be sent is handed to `keep` before moving on: waiting files are tried again
 * later, and a file the server refused stays with the reason until the person changes it.
 */
export interface StagedUploadResult {
  /** What is still on this device; null when everything went through. */
  remaining: TransactionDocumentChanges | null
  /** The connection or server failure that stopped the run, if one did. */
  interrupted?: unknown
  refused: PendingVaultDocument[]
}

interface StagedUploadOptions {
  targetId: string
  changes: TransactionDocumentChanges
  keep: (remaining: TransactionDocumentChanges | null) => Promise<void>
  /** Leaves out files already refused once; only the person can change that answer. */
  skipRefused?: boolean
}

const RETRYABLE_STATUSES = new Set([0, 401, 408, 423, 425, 429])

function isRetryable(error: unknown): boolean {
  const status = getStatus(error)
  if (status !== undefined) return RETRYABLE_STATUSES.has(status) || status >= 500
  return (typeof navigator !== 'undefined' && navigator.onLine === false)
    || error instanceof TypeError
    || (error instanceof Error && /network|fetch|timeout|abort/i.test(`${error.name} ${error.message}`))
}

const isEmpty = (changes: TransactionDocumentChanges) => changes.pending.length === 0 && changes.unlinkIds.length === 0

export async function uploadStagedDocuments({ targetId, changes, keep, skipRefused = false }: StagedUploadOptions): Promise<StagedUploadResult> {
  // Lazy: this runs on the app's critical path, and the vault API and the canvas helper are only
  // needed once there is a file to send.
  const { bulkUpdateDocumentTransactionLinks, createDocumentUploadKey, uploadDocument } = await import('./api/documents')
  let remaining: TransactionDocumentChanges = {
    pending: changes.pending.map(document => ({ ...document, uploadKey: document.uploadKey ?? createDocumentUploadKey() })),
    unlinkIds: changes.unlinkIds,
  }
  const queue = skipRefused ? remaining.pending.filter(document => !document.refusedReason) : remaining.pending
  const update = async (next: TransactionDocumentChanges) => {
    remaining = next
    await keep(isEmpty(next) ? null : next)
  }
  const refused: PendingVaultDocument[] = []
  const finish = (interrupted?: unknown): StagedUploadResult => ({
    remaining: isEmpty(remaining) ? null : remaining,
    interrupted,
    refused,
  })

  // Recorded before the first byte goes out: if the app is closed half way, the next start knows
  // the transaction is saved and these files still are not.
  await keep(isEmpty(remaining) ? null : remaining)

  if (remaining.unlinkIds.length > 0) {
    try {
      // One call for every detach on this transaction. Uploads below stay per file because each
      // carries its own bytes; a link change carries one column.
      await bulkUpdateDocumentTransactionLinks(remaining.unlinkIds.map(id => ({ id, transactionId: null })))
    } catch (error) {
      if (isRetryable(error)) return finish(error)
    }
    await update({ ...remaining, unlinkIds: [] })
  }

  if (queue.length === 0) return finish()
  const { compressImageFile } = await import('./imageCompression')
  for (const document of queue) {
    try {
      await uploadDocument(
        await compressImageFile(document.file),
        document.taxYear,
        targetId,
        document.uploadKey,
        document.reliefCategory,
        document.amount,
        // Files staged by an older version carry an amount and no currency, which was refused.
        document.amount === undefined ? undefined : document.amountCurrency ?? 'MYR',
      )
      await update({ ...remaining, pending: remaining.pending.filter(item => item.uploadKey !== document.uploadKey) })
    } catch (error) {
      if (isRetryable(error)) return finish(error)
      const kept = { ...document, refusedReason: getErrorMessage(error, 'The document was not accepted.') }
      refused.push(kept)
      await update({ ...remaining, pending: remaining.pending.map(item => item.uploadKey === document.uploadKey ? kept : item) })
    }
  }
  return finish()
}

/** What to tell the person about a run that did not send everything, or null when it did. */
export function describeStagedUpload(result: StagedUploadResult): string | null {
  if (result.refused.length > 0) {
    const [first] = result.refused
    const others = result.refused.length - 1
    return `${first.file.name}${others > 0 ? ` and ${others} more` : ''} could not be filed: ${first.refusedReason} `
      + 'The transaction was saved and the file is kept on this device. Edit the transaction to change it or remove it.'
  }
  if (result.interrupted !== undefined) {
    return 'The transaction was saved. Its documents could not be sent yet, so they are kept on this device and will be tried again.'
  }
  return null
}
