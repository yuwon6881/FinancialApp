import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueuedOp } from '../../lib/outbox'
import type { TransactionDocumentChanges } from '../../types'
import { useStagedDocumentRetry } from './useStagedDocumentRetry'

const store = vi.hoisted(() => ({
  listAwaitingTransactionDocumentChanges: vi.fn(),
  keepSentTransactionDocumentChanges: vi.fn(),
}))
const uploadStagedDocuments = vi.hoisted(() => vi.fn())
vi.mock('../../lib/draftTransactionDocuments', () => store)
vi.mock('../../lib/stagedDocumentUpload', () => ({ uploadStagedDocuments, describeStagedUpload: () => 'could not be filed' }))

const waiting = (targetId: string, refusedReason?: string): { targetId: string; changes: TransactionDocumentChanges } => ({
  targetId,
  changes: { pending: [{ file: new File(['x'], 'a.jpg'), taxYear: 2026, reliefCategory: 'medical', uploadKey: 'k', refusedReason }], unlinkIds: [] },
})

const options = (patch: Partial<Parameters<typeof useStagedDocumentRetry>[0]> = {}) => ({
  enabled: true,
  owner: 'sam',
  getPendingOps: () => [] as QueuedOp[],
  pendingCount: 0,
  editingId: null,
  pendingTransactionDocumentsRef: { current: new Map<string, TransactionDocumentChanges>() },
  showToast: vi.fn(),
  ...patch,
})

describe('useStagedDocumentRetry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.listAwaitingTransactionDocumentChanges.mockResolvedValue([waiting('tx-1')])
    uploadStagedDocuments.mockResolvedValue({ remaining: null, refused: [] })
  })

  it('sends what an earlier session left behind when the app opens, and says so', async () => {
    const props = options()
    const synced = vi.fn()
    window.addEventListener('documents-sync', synced)
    renderHook(() => useStagedDocumentRetry(props))

    await waitFor(() => expect(props.showToast).toHaveBeenCalledWith(
      '1 document that was waiting on this device is now in your Vault.', 'Documents Added', 'success'))
    expect(uploadStagedDocuments).toHaveBeenCalledWith(expect.objectContaining({ targetId: 'tx-1', skipRefused: true }))
    expect(synced).toHaveBeenCalledOnce()
    window.removeEventListener('documents-sync', synced)
  })

  it('tries again when the connection returns, quietly while it is still down', async () => {
    uploadStagedDocuments.mockResolvedValueOnce({ remaining: waiting('tx-1').changes, refused: [], interrupted: new Error('offline') })
    const props = options()
    renderHook(() => useStagedDocumentRetry(props))
    await waitFor(() => expect(uploadStagedDocuments).toHaveBeenCalledTimes(1))
    expect(props.showToast).not.toHaveBeenCalled()

    await waitFor(() => {
      window.dispatchEvent(new Event('online'))
      expect(uploadStagedDocuments.mock.calls.length).toBeGreaterThan(1)
    })
  })

  it('leaves alone a transaction being edited, one still queued, and files already refused', async () => {
    store.listAwaitingTransactionDocumentChanges.mockResolvedValue([waiting('editing'), waiting('queued'), waiting('refused', 'Too large.')])
    const props = options({
      editingId: 'editing',
      getPendingOps: () => [{ entity: 'transaction', targetId: 'queued' } as QueuedOp],
    })
    renderHook(() => useStagedDocumentRetry(props))

    await waitFor(() => expect(store.listAwaitingTransactionDocumentChanges).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(uploadStagedDocuments).not.toHaveBeenCalled()
  })

  it('does nothing while the app is locked', async () => {
    renderHook(() => useStagedDocumentRetry(options({ enabled: false })))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(store.listAwaitingTransactionDocumentChanges).not.toHaveBeenCalled()
  })
})
