import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { obfuscateAmount } from './amounts'
import {
  deleteReceiptScanJob,
  fetchReceiptScanJob,
  startReceiptScan,
  startInvestmentScan,
} from './ocr'

const compressionMocks = vi.hoisted(() => ({ compressImageFile: vi.fn() }))
vi.mock('../imageCompression', () => ({
  compressImageFile: compressionMocks.compressImageFile,
  // A browser that can't convert HEIC hands the file back unchanged; these tests send JPEG and PNG.
  prepareUploadFile: async (file: File) => file,
  isHeicFile: (file: File) => /hei[cf]/i.test(file.type),
}))

const jsonResponse = (payload: unknown) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  json: async () => payload,
})

describe('OCR API client', () => {
  beforeEach(() => {
    localStorage.setItem('auth_username', 'alice')
    // The real helper leaves a small file alone; these tests only care that every scan
    // upload goes through it.
    compressionMocks.compressImageFile.mockImplementation(async (file: File) => file)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    compressionMocks.compressImageFile.mockReset()
  })

  it('starts, polls, decodes, and cancels a receipt scan job', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ scanId: 'ocr-1', status: 'queued' }))
      .mockResolvedValueOnce(jsonResponse({
        scanId: 'ocr-1',
        status: 'completed',
        result: {
          description: 'Cafe',
          amount: obfuscateAmount(12.34),
          date: '2026-08-15',
          category: 'Food',
          ledgerCategory: 'Essentials',
          txType: 'outflow',
          confidence: 0.9,
        },
        createdAt: '2026-08-15T00:00:00Z',
        updatedAt: '2026-08-15T00:00:01Z',
        completedAt: '2026-08-15T00:00:01Z',
      }))
      .mockResolvedValueOnce({
        ok: true,
        status: 204,
        headers: { get: () => null },
      })
    vi.stubGlobal('fetch', fetchMock)

    const file = new File(['image'], 'receipt.jpg', { type: 'image/jpeg' })
    await expect(startReceiptScan(file)).resolves.toEqual({ scanId: 'ocr-1', status: 'queued' })
    await expect(fetchReceiptScanJob('ocr-1')).resolves.toMatchObject({
      scanId: 'ocr-1',
      status: 'completed',
      result: expect.objectContaining({ amount: 12.34 }),
    })
    await expect(deleteReceiptScanJob('ocr-1')).resolves.toBeUndefined()

    expect(String(fetchMock.mock.calls[0][0])).toContain('/ocr/scan-receipt/jobs')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
    expect((fetchMock.mock.calls[0][1].body as FormData).get('image')).toBe(file)
    expect(String(fetchMock.mock.calls[1][0])).toContain('/ocr/scan-receipt/jobs/ocr-1')
    expect(fetchMock.mock.calls[1][1]?.method ?? 'GET').toBe('GET')
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE')
  })

  it('downscales a camera photo before uploading it, and sends what came back', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ scanId: 'ocr-2', status: 'queued' }))
    vi.stubGlobal('fetch', fetchMock)
    const photo = new File(['x'.repeat(1024)], 'broker.jpg', { type: 'image/jpeg' })
    const downscaled = new File(['x'], 'broker.webp', { type: 'image/webp' })
    compressionMocks.compressImageFile.mockResolvedValue(downscaled)

    await startInvestmentScan(photo)

    expect(compressionMocks.compressImageFile).toHaveBeenCalledWith(
      photo,
      expect.objectContaining({ maxEdge: 2400 }),
    )
    expect((fetchMock.mock.calls[0][1].body as FormData).get('image')).toBe(downscaled)
  })

  it('rejects an image that exceeds 10MB after compression with server wording', async () => {
    const photo = new File(['x'], 'giant.jpg', { type: 'image/jpeg' })
    const oversized = new File([new Uint8Array(11 * 1024 * 1024)], 'giant.webp', { type: 'image/webp' })
    compressionMocks.compressImageFile.mockResolvedValue(oversized)

    await expect(startReceiptScan(photo)).rejects.toThrow('Receipt image is too large. Please use an image under 10 MB.')
  })
})
