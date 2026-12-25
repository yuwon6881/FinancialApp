import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PendingVaultDocument, TransactionDocumentChanges } from '../types'
import { describeStagedUpload, uploadStagedDocuments } from './stagedDocumentUpload'

const api = vi.hoisted(() => ({
  uploadDocument: vi.fn(),
  bulkUpdateDocumentTransactionLinks: vi.fn(),
  createDocumentUploadKey: () => 'key-new',
}))
vi.mock('./api/documents', () => api)
vi.mock('./imageCompression', () => ({ compressImageFile: async (file: File) => file }))

const httpError = (message: string, status: number) => Object.assign(new Error(message), { status })
const staged = (name: string, patch: Partial<PendingVaultDocument> = {}): PendingVaultDocument => ({
  file: new File(['x'], name, { type: 'image/jpeg' }), taxYear: 2026, reliefCategory: 'medical', uploadKey: `key-${name}`, ...patch,
})

describe('uploadStagedDocuments', () => {
  const kept: (TransactionDocumentChanges | null)[] = []
  const keep = async (remaining: TransactionDocumentChanges | null) => { kept.push(remaining) }

  beforeEach(() => {
    kept.length = 0
    api.uploadDocument.mockReset().mockResolvedValue({ id: 1 })
    api.bulkUpdateDocumentTransactionLinks.mockReset().mockResolvedValue([])
  })

  it('lets go of each file only once the server has it, and stops when the connection does', async () => {
    api.uploadDocument.mockResolvedValueOnce({ id: 1 }).mockRejectedValueOnce(httpError('Service unavailable', 503))

    const result = await uploadStagedDocuments({
      targetId: 'tx-1', changes: { pending: [staged('a'), staged('b'), staged('c')], unlinkIds: [] }, keep,
    })

    expect(api.uploadDocument).toHaveBeenCalledTimes(2)
    expect(result.interrupted).toBeTruthy()
    expect(kept.at(-1)?.pending.map(document => document.uploadKey)).toEqual(['key-b', 'key-c'])
    expect(describeStagedUpload(result)).toMatch(/will be tried again/)
  })

  it('keeps a refused file with its reason and carries on with the rest', async () => {
    api.uploadDocument.mockRejectedValueOnce(httpError('Storage quota exceeded.', 400))

    const result = await uploadStagedDocuments({
      targetId: 'tx-1', changes: { pending: [staged('a'), staged('b')], unlinkIds: [] }, keep,
    })

    expect(api.uploadDocument).toHaveBeenCalledTimes(2)
    expect(result.remaining?.pending).toEqual([expect.objectContaining({ uploadKey: 'key-a', refusedReason: 'Storage quota exceeded.' })])
    expect(describeStagedUpload(result)).toMatch(/^a could not be filed: Storage quota exceeded\./)
  })

  it('sends the same key on a second try, so a file that did arrive is not filed twice', async () => {
    api.uploadDocument.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const changes = { pending: [staged('a', { uploadKey: undefined })], unlinkIds: [] }

    const first = await uploadStagedDocuments({ targetId: 'tx-1', changes, keep })
    await uploadStagedDocuments({ targetId: 'tx-1', changes: first.remaining!, keep })

    expect(api.uploadDocument.mock.calls.map(call => call[3])).toEqual(['key-new', 'key-new'])
    expect(kept.at(-1)).toBeNull()
  })

  it('leaves refused files alone when nobody has changed them', async () => {
    const changes = { pending: [staged('a', { refusedReason: 'Unsupported file type.' })], unlinkIds: [] }
    const result = await uploadStagedDocuments({ targetId: 'tx-1', changes, keep, skipRefused: true })

    expect(api.uploadDocument).not.toHaveBeenCalled()
    expect(result.remaining?.pending).toHaveLength(1)
  })
})
