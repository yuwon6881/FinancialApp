import { afterEach, describe, expect, it, vi } from 'vitest'
import { invalidateAfterLedgerWrite } from './client'
import { invalidateAllDocumentCaches, documentListCacheKey } from './documentsCache'
import { getDocumentConstraints, getTaxReliefCategories, listDocuments } from './documents'
import { fetchDashboard } from './financial'

const response = (payload: unknown, etag: string | null = null) => ({
  ok: true,
  status: 200,
  headers: { get: (name: string) => name.toLowerCase() === 'etag' ? etag : null },
  json: async () => payload,
})

describe('document cache keys and conditional reads', () => {
  afterEach(() => {
    invalidateAllDocumentCaches()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('includes pagination, filter set, and sort in the list key', () => {
    expect(documentListCacheKey(2026, undefined, 0, 10, ['education', 'lifestyle'], 'name-asc'))
      .toBe(documentListCacheKey(2026, undefined, 0, 10, ['lifestyle', 'education'], 'name-asc'))
    expect(documentListCacheKey(2026, undefined, 0, 10)).not.toBe(documentListCacheKey(2026, undefined, 10, 10))
    expect(documentListCacheKey(2026, undefined, 0, 10)).not.toBe(documentListCacheKey(2026, undefined, 0, 10, [], 'name-asc'))
  })

  it('revalidates an expired page with its ETag while keeping pages separate', async () => {
    vi.useFakeTimers()
    const payload = { items: [], totalCount: 0 }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response(payload, '"page-0"'))
      .mockResolvedValueOnce(response({ items: [], totalCount: 11 }, '"page-1"'))
      .mockResolvedValueOnce({
        ok: false,
        status: 304,
        headers: { get: (name: string) => name.toLowerCase() === 'etag' ? '"page-0"' : null },
      })
    vi.stubGlobal('fetch', fetchMock)

    await listDocuments(2026, undefined, 0, 10)
    await listDocuments(2026, undefined, 10, 10)
    vi.advanceTimersByTime(15_001)
    const refreshed = await listDocuments(2026, undefined, 0, 10)

    expect(refreshed).toEqual(payload)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(String(fetchMock.mock.calls[1][0])).toContain('skip=10')
  })

  it('keeps the upload limits and relief categories across a ledger write, and nothing that holds money', async () => {
    const fetchMock = vi.fn(async (input: unknown) => response(
      String(input).includes('/documents/relief-categories') ? [] : { setting: {}, stats: {}, categories: [], items: [], totalCount: 0 },
    ))
    vi.stubGlobal('fetch', fetchMock)
    const asked = (path: string) => fetchMock.mock.calls.filter(([input]) => String(input).includes(path)).length
    const readAll = async () => {
      await getDocumentConstraints()
      await getTaxReliefCategories(2026)
      await listDocuments(2026, undefined, 0, 10)
      // A closed month is the longest-kept read, and an entry can still be dated into it.
      await fetchDashboard('Jan', 2020).catch(() => undefined)
    }

    await readAll()
    const dashboardReads = asked('/financial/dashboard')
    invalidateAfterLedgerWrite()
    await readAll()

    expect(asked('/documents/constraints')).toBe(1)
    expect(asked('/documents/relief-categories')).toBe(1)
    expect(asked('/documents?')).toBe(2)
    expect(asked('/financial/dashboard')).toBe(dashboardReads * 2)
    expect(dashboardReads).toBeGreaterThan(0)
  })
})
