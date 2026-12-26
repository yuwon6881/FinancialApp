import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidateAllDocumentCaches } from './documentsCache'
import {
  bulkDeleteDocuments,
  bulkUpdateDocumentCategories,
  bulkUpdateDocumentTransactionLinks,
  addTaxReliefCategory,
  deleteDocument,
  downloadDocument,
  downloadSelectedDocumentArchive,
  getDocumentContent,
  getDocumentOverview,
  getTaxReliefCategories,
  saveTaxReliefSharedCap,
  listDocuments,
  listDocumentsToReview,
  primeDocumentOverview,
  updateDocument,
  uploadDocument,
  uploadDocuments,
} from './documents'

const okJson = (payload: unknown) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  json: async () => payload,
})

describe('documents API', () => {
  afterEach(() => {
    invalidateAllDocumentCaches()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('sends each file of a batch on its own, so their sizes never add up, and returns per-file results', async () => {
    const fetchMock = vi.fn(async (_url: string, init: { body: FormData }) => (init.body.get('file') as File).name === 'one.pdf'
      ? okJson({ id: 1 })
      : { ...okJson({ message: 'The document exceeds the maximum allowed size.' }), ok: false, status: 400 })
    vi.stubGlobal('fetch', fetchMock)
    const files = [
      new File(['one'], 'one.pdf', { type: 'application/pdf' }),
      new File(['two'], 'too-large.pdf', { type: 'application/pdf' }),
    ]

    const results = await uploadDocuments(files, 2025, 'lifestyle')

    expect(results).toEqual([
      expect.objectContaining({ fileName: 'one.pdf', uploaded: true, id: 1 }),
      expect.objectContaining({ fileName: 'too-large.pdf', uploaded: false, message: 'The document exceeds the maximum allowed size.' }),
    ])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const forms = fetchMock.mock.calls.map(call => call[1].body)
    expect(forms.map(form => form.getAll('file').length)).toEqual([1, 1])
    expect(forms[0].get('reliefCategory')).toBe('lifestyle')
    expect(forms[0].get('clientKey')).not.toBe(forms[1].get('clientKey'))
  })

  it('repeats the key when the same file is sent again, and changes it when it is filed elsewhere', async () => {
    const fetchMock = vi.fn(async (_url: string, _init: { body: FormData }) => okJson({ id: 1 }))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File(['one'], 'one.pdf', { type: 'application/pdf' })

    await uploadDocuments([file], 2025, 'lifestyle')
    await uploadDocuments([file], 2025, 'lifestyle')
    await uploadDocuments([file], 2024, 'lifestyle')

    const [first, again, elsewhere] = fetchMock.mock.calls.map(call => call[1].body.get('clientKey'))
    expect(first).toBeTruthy()
    expect(again).toBe(first)
    expect(elsewhere).not.toBe(first)
  })

  it('asks for the amounts to review by status, page after page', async () => {
    const item = (id: number, amountStatus: string) => ({ id, amountStatus })
    const fetchMock = vi.fn(async (url: string) => {
      const skip = Number(new URL(url, 'https://x.test').searchParams.get('skip') ?? 0)
      const items = skip === 0
        ? Array.from({ length: 100 }, (_, index) => item(index + 1, 'NeedsReview'))
        : [item(101, 'NeedsReview'), item(102, 'Confirmed')]
      return okJson({ items, totalCount: 102 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const documents = await listDocumentsToReview(2025)

    expect(documents).toHaveLength(101)
    expect(String(fetchMock.mock.calls[0][0])).toContain('amountStatus=NeedsReview')
  })

  it('deletes more documents than one request may carry', async () => {
    const fetchMock = vi.fn(async (_url: string, init: { body: string }) => okJson({
      results: (JSON.parse(init.body) as { ids: number[] }).ids.map(id => ({ id, deleted: true })),
    }))
    vi.stubGlobal('fetch', fetchMock)

    const results = await bulkDeleteDocuments(Array.from({ length: 230 }, (_, index) => index + 1))

    expect(results).toHaveLength(230)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('saves multiple document category changes in one request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({
      results: [
        { id: 1, updated: true },
        { id: 2, updated: false, message: 'The category is not configured for this document\'s tax year.' },
      ],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const results = await bulkUpdateDocumentCategories([
      { id: 1, reliefCategory: 'education' },
      { id: 2, reliefCategory: 'lifestyle' },
    ])

    expect(results[0].updated).toBe(true)
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({
      updates: [
        { id: 1, reliefCategory: 'education' },
        { id: 2, reliefCategory: 'lifestyle' },
      ],
    }))
  })

  it('chunks category changes at the server limit', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { updates: { id: number; reliefCategory: string }[] }
      return okJson({ results: body.updates.map(update => ({ id: update.id, updated: true })) })
    })
    vi.stubGlobal('fetch', fetchMock)

    const updates = Array.from({ length: 101 }, (_, id) => ({ id: id + 1, reliefCategory: 'education' }))
    const results = await bulkUpdateDocumentCategories(updates)

    expect(results).toHaveLength(101)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).updates).toHaveLength(100)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).updates).toHaveLength(1)
  })

  it('relinks documents to transactions in one request', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => okJson({
      results: [{ id: 1, updated: true }, { id: 2, updated: true }],
    }))
    vi.stubGlobal('fetch', fetchMock)

    const results = await bulkUpdateDocumentTransactionLinks([
      { id: 1, transactionId: null },
      { id: 2, transactionId: 'tx-9' },
    ])

    expect(results.every(result => result.updated)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/documents/bulk-update-transaction-links')
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({
      updates: [
        { id: 1, transactionId: null },
        { id: 2, transactionId: 'tx-9' },
      ],
    }))
  })

  it('chunks link changes at the server limit', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { updates: { id: number }[] }
      return okJson({ results: body.updates.map(update => ({ id: update.id, updated: true })) })
    })
    vi.stubGlobal('fetch', fetchMock)

    const updates = Array.from({ length: 101 }, (_, id) => ({ id: id + 1, transactionId: null }))
    const results = await bulkUpdateDocumentTransactionLinks(updates)

    expect(results).toHaveLength(101)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).updates).toHaveLength(100)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).updates).toHaveLength(1)
  })

  it('sends nothing when there are no links to change', async () => {
    // Post-sync reconciliation calls this for every synced transaction, and most carry no detaches.
    const fetchMock = vi.fn(async () => okJson({ results: [] }))
    vi.stubGlobal('fetch', fetchMock)

    expect(await bulkUpdateDocumentTransactionLinks([])).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('invalidates cached relief categories after a category mutation', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(okJson([{ id: 'lifestyle', name: 'Lifestyle', limit: 100 }]))
      .mockResolvedValueOnce(okJson({ id: 'education', name: 'Education', limit: 200 }))
      .mockResolvedValueOnce(okJson([
        { id: 'lifestyle', name: 'Lifestyle', limit: 100 },
        { id: 'education', name: 'Education', limit: 200 },
      ]))
    vi.stubGlobal('fetch', fetchMock)

    await getTaxReliefCategories(2026)
    await addTaxReliefCategory(2026, { name: 'Education', limit: 200 })
    const categories = await getTaxReliefCategories(2026)

    expect(categories).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('sends a shared cap with its own id, and nothing but the id to remove it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ...okJson(undefined), status: 204 })
    vi.stubGlobal('fetch', fetchMock)
    const input = { name: 'Medical', limit: 500, categoryIds: ['a', 'b'] }

    await saveTaxReliefSharedCap('POST', 2026, 'cap-1', input)
    await saveTaxReliefSharedCap('PATCH', 2026, 'cap-1', input)
    await saveTaxReliefSharedCap('DELETE', 2026, 'cap-1')

    expect(fetchMock.mock.calls.map(([url, init]) => [String(url).replace(/^.*\/documents/, ''), init.method, init.body && JSON.parse(init.body)])).toEqual([
      ['/relief-shared-caps/2026', 'POST', { id: 'cap-1', ...input }],
      ['/relief-shared-caps/2026/cap-1', 'PATCH', { id: 'cap-1', ...input }],
      ['/relief-shared-caps/2026/cap-1', 'DELETE', undefined],
    ])
  })

  it('keeps relief-category reference data cached after an ordinary document mutation', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(okJson([{ id: 'lifestyle', name: 'Lifestyle', limit: 100 }]))
      .mockResolvedValueOnce({ ...okJson(undefined), status: 204 })
    vi.stubGlobal('fetch', fetchMock)

    await getTaxReliefCategories(2026)
    await deleteDocument(4)
    await getTaxReliefCategories(2026)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('uploads multipart data without setting a content-type header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okJson({ id: 1 }))
    vi.stubGlobal('fetch', fetchMock)
    const file = new File(['%PDF-1.4 test'], 'test.pdf', { type: 'application/pdf' })

    await uploadDocument(file, 2026, undefined, undefined, 'lifestyle', 123.45, 'OTHER')

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/documents')
    expect(init.method).toBe('POST')
    expect(init.body).toBeInstanceOf(FormData)
    expect(new Headers(init.headers).has('Content-Type')).toBe(false)
    const formData = init.body as FormData
    expect(formData.get('file')).toBe(file)
    expect(formData.get('taxYear')).toBe('2026')
    expect(formData.get('reliefCategory')).toBe('lifestyle')
    expect(formData.get('amount')).toBe('123.45')
    expect(formData.get('amountCurrency')).toBe('OTHER')
  })

  it('lists with filters and sends authenticated mutation requests', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(okJson({ items: [], totalCount: 0 }))
      .mockResolvedValueOnce(okJson({
        id: 4,
        originalFileName: 'tax.pdf',
        contentType: 'application/pdf',
        sizeBytes: 10,
        taxYear: 2025,
        uploadedAt: '2026-01-01T00:00:00Z',
        retentionUntil: '2032-12-31',
      }))
      .mockResolvedValueOnce({ ...okJson(undefined), status: 204 })
    vi.stubGlobal('fetch', fetchMock)

    await listDocuments(2026, 'tx-1', 50, 25, ['education'], 'name-asc')
    await updateDocument(4, { transactionId: null })
    await deleteDocument(4)

    const listUrl = String(fetchMock.mock.calls[0][0])
    expect(listUrl).toContain('taxYear=2026')
    expect(listUrl).toContain('transactionId=tx-1')
    expect(listUrl).not.toContain('search=')
    expect(listUrl).toContain('reliefCategory=education')
    expect(listUrl).toContain('sort=name-asc')
    expect(fetchMock.mock.calls[1][1].method).toBe('PATCH')
    expect(fetchMock.mock.calls[1][1].body).toBe('{"transactionId":null}')
    expect(fetchMock.mock.calls[2][1].method).toBe('DELETE')
  })

  it('downloads through apiFetch and honors the response filename', async () => {
    const createObjectUrl = vi.fn(() => 'blob:test')
    const revokeObjectUrl = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL: createObjectUrl, revokeObjectURL: revokeObjectUrl })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: (name: string) => name.toLowerCase() === 'content-disposition'
        ? "attachment; filename*=UTF-8''filed%20return.pdf"
        : null },
      blob: async () => new Blob(['vault bytes'], { type: 'application/pdf' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    vi.useFakeTimers()
    await downloadDocument(9, 'fallback.pdf')

    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/documents/9/content')
    expect(createObjectUrl).toHaveBeenCalledOnce()
    // The browser is still reading it when the click returns.
    expect(revokeObjectUrl).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test')
  })

  it('returns authenticated document content for an inline preview', async () => {
    const blob = new Blob(['vault bytes'], { type: 'application/pdf' })
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: (name: string) => {
        if (name.toLowerCase() === 'content-disposition') return "attachment; filename*=UTF-8''filed%20return.pdf"
        if (name.toLowerCase() === 'content-type') return 'application/pdf'
        return null
      } },
      blob: async () => blob,
    })
    vi.stubGlobal('fetch', fetchMock)

    const content = await getDocumentContent(9, 'fallback.pdf')

    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/documents/9/content')
    expect(content).toEqual({ blob, fileName: 'filed return.pdf', contentType: 'application/pdf' })
  })

  it('downloads a ZIP archive for the selected documents', async () => {
    const createObjectUrl = vi.fn(() => 'blob:selected')
    const revokeObjectUrl = vi.fn()
    vi.stubGlobal('URL', { ...URL, createObjectURL: createObjectUrl, revokeObjectURL: revokeObjectUrl })
    sessionStorage.setItem('csrf_token', 'test-token')
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      blob: async () => new Blob(['zip bytes'], { type: 'application/zip' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    vi.useFakeTimers()
    await downloadSelectedDocumentArchive([3, 7])

    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/documents/export-selected')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
    expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ ids: [3, 7] }))
    expect(createObjectUrl).toHaveBeenCalledOnce()
    vi.runAllTimers()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:selected')
    sessionStorage.removeItem('csrf_token')
  })

  describe('caching behavior', () => {
    beforeEach(() => {
      invalidateAllDocumentCaches()
      vi.useFakeTimers()
    })

    it('deduplicates identical document list requests', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okJson({ items: [], totalCount: 0 }))
      vi.stubGlobal('fetch', fetchMock)

      const first = listDocuments(2026, undefined, 0, 50)
      const second = listDocuments(2026, undefined, 0, 50)

      await Promise.all([first, second])
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('drops an older overview validator when partial bootstrap primes authoritative data', async () => {
      const oldOverview = {
        usage: { totalBytes: 10, documentCount: 1, quotaBytes: 1_000 },
        availableYears: [2026],
        retention: { taxYears: [], noticeWindowDays: 180, keepYears: 7 },
        selectedTaxYear: 2026,
        summary: null,
        reliefCategories: [],
      }
      const refreshedOverview = {
        ...oldOverview,
        usage: { ...oldOverview.usage, totalBytes: 20, documentCount: 2 },
      }
      const serverAfterExpiry = {
        ...refreshedOverview,
        usage: { ...refreshedOverview.usage, totalBytes: 30, documentCount: 3 },
      }
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(new Response(JSON.stringify(oldOverview), {
          status: 200,
          headers: { ETag: 'W/"old-overview"', 'Content-Type': 'application/json' },
        }))
        .mockResolvedValueOnce(okJson(serverAfterExpiry))
      vi.stubGlobal('fetch', fetchMock)

      await expect(getDocumentOverview()).resolves.toEqual(oldOverview)
      primeDocumentOverview(refreshedOverview)
      await expect(getDocumentOverview()).resolves.toEqual(refreshedOverview)
      vi.advanceTimersByTime(30_001)
      await expect(getDocumentOverview()).resolves.toEqual(serverAfterExpiry)

      expect(fetchMock).toHaveBeenCalledTimes(2)
      const afterPrimeHeaders = new Headers(fetchMock.mock.calls[1][1].headers)
      expect(afterPrimeHeaders.has('If-None-Match')).toBe(false)
    })

    it('different tax years, offsets, and page sizes do not collide', async () => {
      const fetchMock = vi.fn().mockResolvedValue(okJson({ items: [], totalCount: 0 }))
      vi.stubGlobal('fetch', fetchMock)

      await listDocuments(2025, undefined, 0, 50)
      await listDocuments(2026, undefined, 0, 50)
      await listDocuments(2025, undefined, 50, 50)
      await listDocuments(2025, undefined, 0, 25)

      expect(fetchMock).toHaveBeenCalledTimes(4)
    })

    it('upload/update/delete invalidates the correct keys', async () => {
      const fetchMock = vi.fn()
        .mockResolvedValueOnce(okJson({ items: [], totalCount: 0 }))
        .mockResolvedValueOnce(okJson({ id: 1 }))
        .mockResolvedValueOnce(okJson({ items: [], totalCount: 0 }))
        .mockResolvedValueOnce(okJson({ id: 1 }))
        .mockResolvedValueOnce(okJson({ items: [], totalCount: 0 }))
        .mockResolvedValueOnce({ ...okJson(undefined), status: 204 })
        .mockResolvedValueOnce(okJson({ items: [], totalCount: 0 }))

      vi.stubGlobal('fetch', fetchMock)

      await listDocuments(2026)
      await listDocuments(2026)

      await uploadDocument(new File([''], 'test.pdf'), 2026, undefined, undefined, 'lifestyle')
      await listDocuments(2026)
      await listDocuments(2026)

      await updateDocument(1, { transactionId: 'test' })
      await listDocuments(2026)

      await deleteDocument(1)
      await listDocuments(2026)

      expect(fetchMock).toHaveBeenCalledTimes(7)
    })
  })
})
