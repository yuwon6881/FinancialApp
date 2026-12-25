import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useDocumentsView } from './useDocumentsView'
import { EMPTY_RETENTION_REVIEW } from '../../../lib/documentRetention'

const api = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  getDocumentOverview: vi.fn(),
  getTaxReliefCategories: vi.fn(),
  getTaxReliefCategoryBatch: vi.fn(),
  addTaxReliefCategory: vi.fn(),
  updateTaxReliefCategory: vi.fn(),
  deleteTaxReliefCategory: vi.fn(),
  bulkDeleteDocuments: vi.fn(),
  deleteDocument: vi.fn(),
  updateDocument: vi.fn(),
  bulkUpdateDocumentCategories: vi.fn(),
}))

vi.mock('../../../lib/api/documents', () => api)

const document = {
  id: 1,
  originalFileName: 'tax.pdf',
  contentType: 'application/pdf',
  sizeBytes: 12,
  taxYear: 2026,
  transactionId: null,
  uploadedAt: '2026-07-29T00:00:00Z',
  retentionUntil: '2033-12-31',
  reliefCategory: null,
  amount: null,
  amountCurrency: 'MYR',
  amountStatus: 'Unavailable',
  amountConfidence: null,
  amountExtractionMessage: null,
}

const documentOverview = {
  usage: { totalBytes: 12, documentCount: 1 },
  availableYears: [2026, 2025],
  retention: EMPTY_RETENTION_REVIEW,
  selectedTaxYear: 2026,
  summary: {
    taxYear: 2026,
    confirmedAmount: 0,
    pendingReviewAmount: 0,
    documentCount: 1,
    categories: [],
  },
  reliefCategories: [],
}

describe('useDocumentsView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.listDocuments.mockResolvedValue({ items: [document], totalCount: 1 })
    api.getTaxReliefCategories.mockResolvedValue([])
    api.getDocumentOverview.mockResolvedValue(documentOverview)
    api.addTaxReliefCategory.mockResolvedValue({ id: 'category', name: 'Category', limit: 100 })
    api.updateTaxReliefCategory.mockResolvedValue({ id: 'category', name: 'Category', limit: 100 })
    api.deleteTaxReliefCategory.mockResolvedValue(undefined)
    api.bulkDeleteDocuments.mockResolvedValue([])
    api.deleteDocument.mockResolvedValue(undefined)
    api.bulkUpdateDocumentCategories.mockResolvedValue([{ id: 1, updated: true }])
  })

  it('loads documents and usage, then updates local state after deletion', async () => {
    const { result } = renderHook(() => useDocumentsView())

    await waitFor(() => expect(result.current.documents).toEqual([document]))
    expect(result.current.isInitialLoading).toBe(false)
    expect(result.current.usage).toEqual({ totalBytes: 12, documentCount: 1 })

    api.getDocumentOverview.mockResolvedValue({ ...documentOverview, usage: { totalBytes: 0, documentCount: 0 } })
    await act(async () => {
      await result.current.deleteDocument(1)
    })

    expect(api.deleteDocument).toHaveBeenCalledWith(1)
    expect(result.current.documents).toEqual([])
    expect(result.current.totalCount).toBe(0)
    await waitFor(() => expect(result.current.usage).toEqual({ totalBytes: 0, documentCount: 0 }))
  })

  it('recovers an initially unavailable overview independently of the document list', async () => {
    api.getDocumentOverview.mockRejectedValueOnce(new Error('Overview unavailable'))
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.overviewError).toBeTruthy())
    await waitFor(() => expect(result.current.documents).toEqual([document]))

    await act(async () => { await result.current.loadOverview(undefined, true) })

    expect(result.current.overviewError).toBeNull()
    expect(result.current.usage).toEqual(documentOverview.usage)
    expect(result.current.summary).toEqual(documentOverview.summary)
  })

  it('batches distinct historical years on a mixed page', async () => {
    const items = [2024, 2023, 2024].map((taxYear, id) => ({ ...document, taxYear, id }))
    api.listDocuments.mockResolvedValue({ items, totalCount: items.length })
    api.getTaxReliefCategoryBatch.mockResolvedValue({ 2024: [], 2023: [] })
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.reliefCategoriesByTaxYear[2023]).toEqual([]))
    expect(api.getTaxReliefCategoryBatch).toHaveBeenCalledWith([2024, 2023])
  })

  it('keeps a relief category list for every tax year on screen, not just the overview year', async () => {
    // The all-years list mixes tax years, and each row's category picker reads this map by the
    // document's own year. The overview only ever describes one year, so the other years' rows
    // were left with no options and their existing category rendered as blank.
    const olderDocument = { ...document, id: 2, taxYear: 2024, reliefCategory: 'education' }
    api.listDocuments.mockResolvedValue({ items: [document, olderDocument], totalCount: 2 })
    api.getTaxReliefCategories.mockResolvedValue([{ id: 'education', name: 'Education', limit: 7000 }])

    const { result } = renderHook(() => useDocumentsView())

    await waitFor(() => expect(result.current.reliefCategoriesByTaxYear[2024]).toEqual([
      { id: 'education', name: 'Education', limit: 7000 },
    ]))
    expect(api.getTaxReliefCategories).toHaveBeenCalledWith(2024)
    // The overview already answered for its own year, so that year is never asked for separately.
    expect(api.getTaxReliefCategories).not.toHaveBeenCalledWith(2026)
    expect(result.current.reliefCategoriesByTaxYear[2026]).toEqual([])
  })

  it('keeps other years\' relief categories when the overview reloads', async () => {
    const olderDocument = { ...document, id: 2, taxYear: 2024, reliefCategory: 'education' }
    api.listDocuments.mockResolvedValue({ items: [document, olderDocument], totalCount: 2 })
    api.getTaxReliefCategories.mockResolvedValue([{ id: 'education', name: 'Education', limit: 7000 }])

    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.reliefCategoriesByTaxYear[2024]).toHaveLength(1))

    await act(async () => {
      await result.current.loadOverview(2026)
    })

    expect(result.current.reliefCategoriesByTaxYear[2024]).toHaveLength(1)
  })

  it('surfaces a failed document read and clears the error after a successful retry', async () => {
    api.listDocuments.mockRejectedValue(new Error('Vault service is unavailable.'))
    const { result } = renderHook(() => useDocumentsView())

    await waitFor(() => expect(result.current.loadError).toBe('Vault service is unavailable.'))
    expect(result.current.documents).toEqual([])
    expect(result.current.isInitialLoading).toBe(false)

    api.listDocuments.mockResolvedValue({ items: [document], totalCount: 1 })
    await act(async () => {
      await result.current.loadDocuments()
    })

    expect(result.current.loadError).toBeNull()
    expect(result.current.documents).toEqual([document])
  })

  it('refreshes the tax insights after deleting a single document', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.documents).toEqual([document]))

    const overviewCallsBefore = api.getDocumentOverview.mock.calls.length

    await act(async () => {
      await result.current.deleteDocument(1)
    })

    // The deleted document's amount counted towards the relief summary and its year towards the
    // retention notice. Only bulk delete used to refresh them, so deleting one document left the
    // tracker claiming money from a file that no longer existed.
    await waitFor(() => {
      expect(api.getDocumentOverview.mock.calls.length).toBeGreaterThan(overviewCallsBefore)
    })
  })

  it('applies an authoritative overview supplied by partial bootstrap before reloading the page', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.documents).toEqual([document]))

    const overviewCallsBefore = api.getDocumentOverview.mock.calls.length
    const suppliedOverview = {
      ...documentOverview,
      usage: { totalBytes: 24, documentCount: 2 },
      availableYears: [2026, 2025],
    }
    let acknowledged: Promise<void> | undefined
    act(() => {
      window.dispatchEvent(new CustomEvent('documents-sync', {
        detail: {
          overview: suppliedOverview,
          acknowledge: (work: Promise<void>) => { acknowledged = work },
        },
      }))
    })
    await act(async () => { await acknowledged })

    expect(result.current.usage).toEqual(suppliedOverview.usage)
    expect(api.getDocumentOverview.mock.calls.length).toBe(overviewCallsBefore)
    expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc')
  })

  it('keeps the reader on their page when a sync refreshes the list, and clamps an emptied page', async () => {
    api.listDocuments.mockResolvedValue({ items: [document], totalCount: 25 })
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.totalCount).toBe(25))
    act(() => result.current.setPage(3))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 20, 10, [], 'uploaded-desc'))

    const sync = async () => {
      let acknowledged: Promise<void> | undefined
      act(() => {
        window.dispatchEvent(new CustomEvent('documents-sync', {
          detail: { overview: documentOverview, acknowledge: (work: Promise<void>) => { acknowledged = work } },
        }))
      })
      await act(async () => { await acknowledged })
    }
    await sync()
    expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 20, 10, [], 'uploaded-desc')
    expect(result.current.page).toBe(3)

    // Another device deleted enough documents that page 3 no longer exists.
    api.listDocuments.mockImplementation(async (_year: number, _q: unknown, skip: number) => (
      skip >= 20 ? { items: [], totalCount: 15 } : { items: [document], totalCount: 15 }
    ))
    await sync()
    await waitFor(() => expect(result.current.page).toBe(2))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 10, 10, [], 'uploaded-desc'))
  })

  it('clamps the page and reloads after bulk deletion removes the current page', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    api.listDocuments.mockResolvedValue({ items: [document], totalCount: 11 })
    act(() => result.current.setPage(2))
    await waitFor(() => {
      expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 10, 10, [], 'uploaded-desc')
      expect(result.current.totalCount).toBe(11)
    })

    api.bulkDeleteDocuments.mockResolvedValue([{ id: 1, deleted: true }])
    await act(async () => {
      await result.current.bulkDelete([1])
    })

    await waitFor(() => expect(result.current.page).toBe(1))
    expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc')
  })

  it('reloads page one when the tax-year filter changes', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalled())

    act(() => result.current.setTaxYear(2025))

    await waitFor(() => {
      expect(api.listDocuments).toHaveBeenLastCalledWith(2025, undefined, 0, 10, [], 'uploaded-desc')
    })
  })

  it('requests later pages from the server and resets the offset when the page size changes', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    act(() => result.current.setPage(2))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 10, 10, [], 'uploaded-desc'))

    act(() => result.current.setPage(1))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    act(() => result.current.setPageSize(25))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 25, [], 'uploaded-desc'))
    expect(result.current.page).toBe(1)
  })

  it('updates staged category results locally after one bulk request', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.documents).toEqual([document]))

    await act(async () => {
      await result.current.bulkUpdateDocumentCategories([{ id: 1, reliefCategory: 'education' }])
    })

    expect(api.bulkUpdateDocumentCategories).toHaveBeenCalledWith([{ id: 1, reliefCategory: 'education' }])
    expect(result.current.documents[0].reliefCategory).toBe('education')
  })

  it('reloads the active category filter after a bulk category update', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    act(() => result.current.toggleReliefCategory('education'))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['education'], 'uploaded-desc'))

    await act(async () => {
      await result.current.bulkUpdateDocumentCategories([{ id: 1, reliefCategory: 'education' }])
    })

    expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['education'], 'uploaded-desc')
  })

  it('applies a tracker category and document sort through the same paged request', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    act(() => {
      result.current.toggleReliefCategory('education')
      result.current.setSortOrder('name-asc')
    })

    await waitFor(() => {
      expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['education'], 'name-asc')
    })
  })

  it('supports selecting more than one relief category as an OR filter', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    act(() => result.current.toggleReliefCategory('education'))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['education'], 'uploaded-desc'))

    act(() => result.current.toggleReliefCategory('medical'))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['education', 'medical'], 'uploaded-desc'))

    act(() => result.current.toggleReliefCategory('education'))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['medical'], 'uploaded-desc'))
  })
  it('shows exactly one category from the tracker, moving to its tax year first when needed', async () => {
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(api.listDocuments).toHaveBeenCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    act(() => result.current.toggleReliefCategory('education'))
    act(() => result.current.toggleReliefCategory('medical'))
    // Replaces rather than adds: the tracker link means "these documents", not "these as well".
    act(() => result.current.showReliefCategory('lifestyle', 2026))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['lifestyle'], 'uploaded-desc'))

    // From an all-years list the link moves to the tracker's year, and the year change does not
    // wipe the category it was asked to show.
    act(() => result.current.setTaxYear(undefined))
    await waitFor(() => expect(result.current.selectedReliefCategories).toEqual([]))
    act(() => result.current.showReliefCategory('medical', 2025))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2025, undefined, 0, 10, ['medical'], 'uploaded-desc'))
    expect(result.current.taxYear).toBe(2025)
    expect(result.current.selectedReliefCategories).toEqual(['medical'])
  })

  it('keeps the figures of the year on screen when a slower answer for another year arrives', async () => {
    const overviewFor = (year: number) => ({ ...documentOverview, selectedTaxYear: year, summary: { ...documentOverview.summary, taxYear: year } })
    api.getDocumentOverview.mockImplementation(async (year?: number) => overviewFor(year ?? 2026))
    const { result } = renderHook(() => useDocumentsView())
    await waitFor(() => expect(result.current.summary?.taxYear).toBe(2026))
    act(() => result.current.setTaxYear(2026))
    await waitFor(() => expect(result.current.isTaxInsightsLoading).toBe(false))

    let answerSlowly: (value: unknown) => void = () => undefined
    api.getDocumentOverview.mockImplementationOnce(() => new Promise(resolve => { answerSlowly = resolve }))
    act(() => result.current.setTaxYear(2025))
    act(() => result.current.setTaxYear(2026))
    await act(async () => { answerSlowly(overviewFor(2025)) })

    await waitFor(() => expect(result.current.isTaxInsightsLoading).toBe(false))
    expect(result.current.taxYear).toBe(2026)
    expect(result.current.summary?.taxYear).toBe(2026)
  })
})
