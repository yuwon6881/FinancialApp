import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueuedOp } from '../../lib/outbox'
import { saveDraftTransactionDocumentChanges } from '../../lib/draftTransactionDocuments'
import { createOutboxRefreshHandler, type UseOutboxRefreshOptions } from './useOutboxRefresh'

interface StoredRecord { key: string; awaitingUpload?: boolean; pending: { id: string; refusedReason?: string }[] }
const records = vi.hoisted(() => new Map<string, StoredRecord>())
const storedFor = (owner: string, targetId: string) => [...records.values()].find(record =>
  record.key.startsWith(owner) && record.key.endsWith(targetId))

vi.mock('../../lib/localFileStore', () => ({
  DRAFT_DOCUMENTS_STORE: 'transaction-documents',
  requestResult: async (value: unknown) => value,
  withStore: async (_name: string, _mode: string, action: (store: unknown) => unknown) => action({
    get: (key: string) => records.get(key),
    put: (record: StoredRecord) => { records.set(record.key, record) },
    delete: (key: string) => { records.delete(key) },
  }),
}))

const uploadDocument = vi.fn().mockResolvedValue({})
vi.mock('../../lib/api/documents', () => ({
  uploadDocument: (...args: unknown[]) => uploadDocument(...args),
  bulkUpdateDocumentTransactionLinks: vi.fn().mockResolvedValue(undefined),
  createDocumentUploadKey: () => 'key-new',
}))
vi.mock('../../lib/imageCompression', () => ({ compressImageFile: async (file: File) => file }))

const options = (owner?: string): UseOutboxRefreshOptions => ({
  pendingTransactionDocumentsRef: { current: new Map() },
  pendingTransactionDocumentDeletesRef: { current: new Map() },
  showToast: vi.fn(),
  getPendingOps: () => [],
  setError: vi.fn(),
  isServerAwakeRef: { current: true },
  setWishlist: vi.fn(),
  setSavingsGoals: vi.fn(),
  loanData: {} as UseOutboxRefreshOptions['loanData'],
  setRecurringPayments: vi.fn(),
  setAccounts: vi.fn(),
  setCategoriesList: vi.fn(),
  loadAll: vi.fn().mockResolvedValue(undefined),
  selectedMonth: 'Jul',
  selectedYear: 2026,
  unconfirmedSettingWritesRef: { current: new Map() },
  documentOwner: owner,
})

const addOp = { id: 'op-1', entity: 'transaction', type: 'add', targetId: 'tx-1', payload: {} } as unknown as QueuedOp

describe('outbox refresh: attachments waiting on a queued add', () => {
  beforeEach(() => {
    records.clear()
    vi.stubGlobal('indexedDB', {})
    uploadDocument.mockReset()
    uploadDocument.mockResolvedValue({})
  })

  it('uploads attachment changes kept durably across a reload, then clears them', async () => {
    const file = new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' })
    await saveDraftTransactionDocumentChanges('sam', 'tx-1', {
      pending: [{ file, taxYear: 2026, reliefCategory: 'Lifestyle', uploadKey: 'key-1' }],
      unlinkIds: [],
    })

    // Memory is empty, as it is after a reload: only the durable copy remains.
    await createOutboxRefreshHandler(options('sam'))([{ op: addOp }])

    expect(uploadDocument).toHaveBeenCalledWith(expect.objectContaining({ name: 'receipt.jpg' }), 2026, 'tx-1', 'key-1', 'Lifestyle', undefined, undefined)
    expect(storedFor('sam', 'tx-1')).toBeUndefined()
  })

  it('keeps a file the server refused, with the reason, instead of throwing it away', async () => {
    const file = new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' })
    await saveDraftTransactionDocumentChanges('sam', 'tx-1', { pending: [{ file, taxYear: 2026, reliefCategory: 'gone', uploadKey: 'key-1' }], unlinkIds: [] })
    uploadDocument.mockRejectedValue(Object.assign(new Error('The category is not configured for 2026.'), { status: 400 }))
    const handlerOptions = options('sam')

    await createOutboxRefreshHandler(handlerOptions)([{ op: addOp }])

    // Marked as waiting: the transaction is saved, so nothing else would ever look for this file.
    expect(storedFor('sam', 'tx-1')).toMatchObject({
      awaitingUpload: true,
      pending: [{ id: 'key-1', refusedReason: 'The category is not configured for 2026.' }],
    })
    expect(handlerOptions.showToast).toHaveBeenCalledWith(expect.stringContaining('receipt.jpg could not be filed'), expect.any(String), 'error')
  })

  it('does not lose a file attached while an earlier one was still uploading', async () => {
    const first = { file: new File(['a'], 'a.jpg', { type: 'image/jpeg' }), taxYear: 2026, reliefCategory: 'Lifestyle', uploadKey: 'key-a' }
    const second = { file: new File(['b'], 'b.jpg', { type: 'image/jpeg' }), taxYear: 2026, reliefCategory: 'Lifestyle', uploadKey: 'key-b' }
    const handlerOptions = options('sam')
    const staged = handlerOptions.pendingTransactionDocumentsRef.current
    staged.set('tx-1', { pending: [first], unlinkIds: [] })
    uploadDocument.mockImplementationOnce(async () => {
      const current = staged.get('tx-1')!
      staged.set('tx-1', { ...current, pending: [...current.pending, second] })
      return {}
    })

    await createOutboxRefreshHandler(handlerOptions)([{ op: addOp }])

    expect(staged.get('tx-1')?.pending.map(document => document.uploadKey)).toEqual(['key-b'])
    expect(storedFor('sam', 'tx-1')?.pending.map(document => document.id)).toEqual(['key-b'])
  })
})
