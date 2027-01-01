import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VaultDocument } from '../types'
import type { QueuedOp } from '../lib/outbox'
import { EMPTY_RETENTION_REVIEW } from '../lib/documentRetention'

/**
 * First coverage for the Vault page shell itself. Everything asserted here was previously untested,
 * which is how the retention banner, the staged-category bar and both bulk handlers came to carry
 * the bugs this file now pins.
 */

const api = vi.hoisted(() => ({
  listDocuments: vi.fn(),
  listAllDocumentsForTaxYear: vi.fn(),
  listDocumentsToReview: vi.fn(),
  getDocumentOverview: vi.fn(),
  getTaxReliefCategories: vi.fn(),
  bulkUpdateDocumentCategories: vi.fn(),
  bulkDeleteDocuments: vi.fn(),
  deleteDocument: vi.fn(),
  updateDocument: vi.fn(),
  downloadDocument: vi.fn(),
  downloadDocumentArchive: vi.fn(),
  downloadSelectedDocumentArchive: vi.fn(),
  getDocumentConstraints: vi.fn(),
  addTaxReliefCategory: vi.fn(),
  updateTaxReliefCategory: vi.fn(),
  deleteTaxReliefCategory: vi.fn(),
  getDocumentPreviewUrl: vi.fn(() => 'blob:preview'),
  getDocumentContent: vi.fn(),
  getDocumentContentUrl: vi.fn(() => '/documents/1/content'),
}))

vi.mock('../lib/api/documents', () => ({ ...api, DOCUMENT_BULK_LIMIT: 100 }))

import { DocumentsView } from './DocumentsView'
import { AppPrefsContext, AppSyncContext, AppUiContext } from '../contexts/AppContext'

const document: VaultDocument = {
  id: 1,
  originalFileName: 'tax.pdf',
  contentType: 'application/pdf',
  sizeBytes: 12,
  taxYear: 2026,
  transactionId: null,
  uploadedAt: '2026-07-29T00:00:00Z',
  retentionUntil: '2033-12-31',
  reliefCategory: 'lifestyle',
  amount: null,
  amountCurrency: 'MYR',
  amountStatus: 'Unavailable',
  amountConfidence: null,
  amountExtractionMessage: null,
}

const documentOverview = {
  usage: { totalBytes: 12, documentCount: 1, quotaBytes: 1000 },
  availableYears: [2026],
  retention: EMPTY_RETENTION_REVIEW,
  selectedTaxYear: 2026,
  summary: {
    taxYear: 2026,
    confirmedAmount: 0,
    pendingReviewAmount: 0,
    documentCount: 1,
    categories: [],
  },
  reliefCategories: [
    { id: 'lifestyle', name: 'Lifestyle', limit: 2500 },
    { id: 'medical', name: 'Medical', limit: 8000 },
  ],
}

describe('DocumentsView', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  // Which tax year is the current one depends on today, so today is this file's own.
  afterEach(() => { vi.useRealTimers() })
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-09-15T04:00:00Z'), toFake: ['Date'] })
    vi.clearAllMocks()
    api.listDocuments.mockResolvedValue({ items: [document], totalCount: 1 })
    api.getTaxReliefCategories.mockResolvedValue([
      { id: 'lifestyle', name: 'Lifestyle', limit: 2500 },
      { id: 'medical', name: 'Medical', limit: 8000 },
    ])
    api.getDocumentOverview.mockResolvedValue(documentOverview)
    api.deleteDocument.mockResolvedValue(undefined)
  })

  it('says nothing about retention when no year is near its keep-until date', async () => {
    render(<DocumentsView />)

    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })
    expect(screen.getByRole('combobox', { name: 'Vault tax year' })).toBeTruthy()
    // Exception-only: a notice whose whole message is "all is well" trains the eye to skip the
    // region a real alert lands in.
    expect(screen.queryByText(/older than you need to keep/)).toBeNull()
    expect(screen.queryByText(/Nothing is ever deleted for you/)).toBeNull()
  })

  it('shows an honest retry state instead of a false empty Vault after a load failure', async () => {
    api.listDocuments.mockRejectedValue(new Error('Vault service is unavailable.'))
    render(<DocumentsView />)

    expect((await screen.findByRole('alert', {}, { timeout: 5000 })).textContent).toContain('Documents unavailable')
    expect(screen.getByText('Vault service is unavailable.')).toBeTruthy()
    expect(screen.queryByText(/No documents/i)).toBeNull()

    api.listDocuments.mockResolvedValue({ items: [document], totalCount: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })
    expect(screen.queryByText('Documents unavailable')).toBeNull()
  })

  it('warns before the keep-until date and keeps the manual-only promise', async () => {
    api.getDocumentOverview.mockResolvedValue({ ...documentOverview, retention: {
      taxYears: [
        { taxYear: 2019, documentCount: 3, totalBytes: 1_400_000, keepUntil: '2026-12-31', daysUntilKeepUntil: 150 },
      ],
      noticeWindowDays: 180,
      keepYears: 7,
    } })

    render(<DocumentsView />)

    expect(await screen.findByText('Some tax records can be cleared out soon')).toBeTruthy()
    expect(screen.getByText(/in about 5 months/)).toBeTruthy()
    expect(screen.getByText(/Nothing is ever deleted for you/)).toBeTruthy()

    await waitFor(() => expect(screen.queryByText(/categor(y|ies) changes? staged/i)).toBeNull())
  })

  it('lets a brand-new account set up its first relief category with no documents yet', async () => {
    // Uploading requires a configured category, and the tracker's Manage limits is the only place
    // to add one. An empty vault used to hide the tracker, so a new user could never upload.
    api.listDocuments.mockResolvedValue({ items: [], totalCount: 0 })
    api.getDocumentOverview.mockResolvedValue({
      ...documentOverview,
      // Limits can only be edited for a year that is still open, whatever year the test runs in.
      currentTaxYear: 2026,
      usage: { totalBytes: 0, documentCount: 0, quotaBytes: 1000 },
      availableYears: [],
      selectedTaxYear: 2026,
      summary: null,
      reliefCategories: [],
    })
    const queueMutation = vi.fn(() => true)
    render(
      <AppSyncContext.Provider value={{ queueMutation } as never}>
        <DocumentsView />
      </AppSyncContext.Provider>,
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: /Add category/i }))
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: 'Lifestyle' } })
    fireEvent.change(screen.getByLabelText(/Limit \(MYR\)/), { target: { value: '2500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    await waitFor(() => expect(queueMutation).toHaveBeenCalledWith(
      'taxReliefCategory', 'add', expect.any(String),
      expect.objectContaining({ name: 'Lifestyle', limit: 2500, taxYear: 2026 }),
    ))
    // The list is not narrowed to a year that holds nothing: the empty vault still reads as empty.
    expect(api.listDocuments.mock.calls.every(call => call[0] === undefined)).toBe(true)
  })

  it('opens the document a link names over the year it is filed under', async () => {
    api.listAllDocumentsForTaxYear.mockResolvedValue([{ ...document, id: 8, taxYear: 2024, originalFileName: 'dental.pdf' }])
    api.getDocumentOverview.mockImplementation((year = 2026) => Promise.resolve({
      ...documentOverview, availableYears: [2026, 2024], selectedTaxYear: year,
    }))
    api.getDocumentContent.mockResolvedValue(new Blob(['%PDF'], { type: 'application/pdf' }))
    window.history.replaceState({}, '', '/wealth/vault?document=8&documentYear=2024')
    const { unmount } = render(<DocumentsView />)

    expect(await screen.findByRole('dialog', { name: 'dental.pdf' })).toBeTruthy()
    expect(window.location.search).toBe('')
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2024, undefined, 0, 10, [], 'uploaded-desc'))
    unmount()

    // Sensitive mode keeps the file closed, and still shows where it is.
    api.listAllDocumentsForTaxYear.mockClear()
    window.history.replaceState({}, '', '/wealth/vault?document=8&documentYear=2024')
    render(
      <AppPrefsContext.Provider value={{ currency: 'MYR', hideSensitive: true } as never}>
        <DocumentsView />
      </AppPrefsContext.Provider>,
    )
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(api.listAllDocumentsForTaxYear).not.toHaveBeenCalled()
  })

  it('saves a relief category the moment it is picked', async () => {
    const queueMutation = vi.fn(() => true)
    render(
      <AppSyncContext.Provider value={{ queueMutation } as never}>
        <DocumentsView />
      </AppSyncContext.Provider>,
    )
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })

    const changeButton = screen.queryByLabelText('Change tax relief category for tax.pdf')
    if (changeButton) fireEvent.click(changeButton)

    // CustomSelect is a combobox/listbox, not a native <select>, so it is opened and its option
    // clicked. `fireEvent.change` on it is silently a no-op.
    const selectButtons = await screen.findAllByLabelText('Tax relief category for tax.pdf')
    fireEvent.click(selectButtons[0])
    fireEvent.click((await screen.findAllByRole('option', { name: 'Medical' }))[0])

    // Saved on pick, through the outbox (which carries Undo), with no staged bar to remember.
    expect(queueMutation).toHaveBeenCalledWith('vaultDocument', 'update', '1', expect.objectContaining({
      reliefCategory: 'medical',
      undoSnapshot: expect.objectContaining({ id: 1, reliefCategory: 'lifestyle' }),
    }))
    expect(screen.queryByRole('button', { name: 'Save categories' })).toBeNull()
  })

  it('puts the filter, the sort and Select in one row, which selecting takes over', async () => {
    render(<DocumentsView />)
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })

    const row = screen.getByTestId('document-selection-toolbar')
    expect(within(row).getByRole('button', { name: 'Filter documents by relief' })).toBeTruthy()
    expect(within(row).getByRole('combobox', { name: 'Sort vault documents' })).toBeTruthy()
    fireEvent.click(within(row).getByRole('button', { name: 'Select' }))
    expect(within(row).getByRole('checkbox', { name: 'Select all documents on this page' })).toBeTruthy()
    expect(within(row).queryByRole('combobox', { name: 'Sort vault documents' })).toBeNull()
  })

  it('keeps the filters in reach when the documents fail to load', async () => {
    api.listDocuments.mockRejectedValue(new Error('Vault service is unavailable.'))
    render(<DocumentsView />)

    await screen.findByRole('alert', {}, { timeout: 5000 })
    expect(screen.getAllByRole('button', { name: 'Filter documents by relief' })).toHaveLength(1)
  })

  it('refreshes the tax insights after a single delete, so the tracker cannot go stale', async () => {
    render(<DocumentsView />)
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })

    const overviewCallsBefore = api.getDocumentOverview.mock.calls.length

    fireEvent.click(screen.getAllByLabelText(/^Delete tax\.pdf$/i)[0])
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(api.deleteDocument).toHaveBeenCalledWith(1))
    await waitFor(() =>
      expect(api.getDocumentOverview.mock.calls.length).toBeGreaterThan(overviewCallsBefore))
  })
  it('filters by relief through the explicit Relief control and the tracker link, never the bar', async () => {
    api.getDocumentOverview.mockResolvedValue({
      ...documentOverview,
      summary: {
        ...documentOverview.summary,
        categories: [
          { id: 'lifestyle', name: 'Lifestyle', limit: 2500, confirmedAmount: 0, pendingReviewAmount: 0, documentCount: 1, pendingReviewCount: 0 },
          { id: 'medical', name: 'Medical', limit: 8000, confirmedAmount: 0, pendingReviewAmount: 0, documentCount: 0, pendingReviewCount: 0 },
        ],
      },
    })
    render(<DocumentsView />)
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })

    // The relief line opens to every relief; a relief's link narrows the list to it.
    fireEvent.click(screen.getByRole('button', { name: 'Details for 2026 tax relief' }))
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 doc in Lifestyle' }))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['lifestyle'], 'uploaded-desc'))

    // The active filter is spelled out above the list and removable from there.
    expect(screen.getByRole('button', { name: 'Filter documents by relief, 1 selected' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear Lifestyle relief filter' }))
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, [], 'uploaded-desc'))

    // The Relief control lists every category, with this year's counts, and each one toggles.
    fireEvent.click(screen.getByRole('button', { name: 'Filter documents by relief' }))
    const dialog = await screen.findByRole('dialog', { name: 'Filter documents by relief' })
    const medical = within(dialog).getByRole('button', { name: /Medical/ })
    expect(medical.getAttribute('aria-pressed')).toBe('false')
    expect(medical.textContent).toContain('0')
    fireEvent.click(medical)
    await waitFor(() => expect(api.listDocuments).toHaveBeenLastCalledWith(2026, undefined, 0, 10, ['medical'], 'uploaded-desc'))
    expect(within(dialog).getByRole('button', { name: /Medical/ }).getAttribute('aria-pressed')).toBe('true')
  })

  const openSelection = async () => {
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByLabelText('Select all documents on this page'))
  }

  it('moves everything selected to another relief in one step, and can move it back', async () => {
    api.bulkUpdateDocumentCategories.mockResolvedValue([{ id: 1, updated: true }])
    const showToast = vi.fn()
    render(<AppUiContext.Provider value={{ showToast, guardSensitive: () => true } as never}><DocumentsView /></AppUiContext.Provider>)
    await openSelection()

    fireEvent.click(screen.getByRole('button', { name: 'Move selected documents to another relief' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Move 1 document' }))
    expect(await screen.findByText('Choose a tax relief category.')).toBeTruthy()

    fireEvent.click(screen.getByRole('combobox', { name: /Tax relief category to move to/ }))
    fireEvent.click(await screen.findByRole('option', { name: 'Medical' }))
    fireEvent.click(screen.getByRole('button', { name: 'Move 1 document' }))

    await waitFor(() => expect(api.bulkUpdateDocumentCategories).toHaveBeenCalledWith([{ id: 1, reliefCategory: 'medical' }]))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('1 document moved to Medical.', 'Documents Moved', 'success', expect.anything()))
    showToast.mock.calls.at(-1)![3].onAction()
    await waitFor(() => expect(api.bulkUpdateDocumentCategories).toHaveBeenLastCalledWith([{ id: 1, reliefCategory: 'lifestyle' }]))
  })

  it('clears out an expired year only after showing what goes and being told to', async () => {
    api.getDocumentOverview.mockResolvedValue({ ...documentOverview, retention: {
      taxYears: [{ taxYear: 2017, documentCount: 2, totalBytes: 2048, keepUntil: '2024-12-31', daysUntilKeepUntil: -700 }],
      noticeWindowDays: 180,
      keepYears: 7,
    } })
    api.listAllDocumentsForTaxYear.mockResolvedValue([
      { ...document, id: 11, taxYear: 2017, sizeBytes: 1024, transactionId: 'tx-9' },
      { ...document, id: 12, taxYear: 2017, sizeBytes: 1024 },
      // Never deleted with the year, whatever the server answered.
      { ...document, id: 13, taxYear: 2025 },
    ])
    api.bulkDeleteDocuments.mockResolvedValue([{ id: 11, deleted: true }, { id: 12, deleted: true }])
    render(<DocumentsView />)

    fireEvent.click(await screen.findByRole('button', { name: 'Delete all 2017 documents' }, { timeout: 5000 }))
    expect(await screen.findByText(/permanently deletes 2 documents \(2 KB\) filed for 2017/)).toBeTruthy()
    expect(screen.getByText(/1 of them is attached to transactions/)).toBeTruthy()
    expect(api.bulkDeleteDocuments).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Delete 2 documents' }))
    await waitFor(() => expect(api.bulkDeleteDocuments).toHaveBeenCalledWith([11, 12]))
  })

  it('offers next year for its limits when the server allows it', async () => {
    api.getDocumentOverview.mockResolvedValue({ ...documentOverview, currentTaxYear: 2026, maxConfigurableTaxYear: 2027 })
    render(<DocumentsView />)
    await waitFor(() => expect(screen.getAllByText('tax.pdf').length).toBeGreaterThan(0), { timeout: 5000 })
    fireEvent.click(screen.getByRole('combobox', { name: 'Vault tax year' }))
    expect(await screen.findByRole('option', { name: '2027' })).toBeTruthy()
  })

  it('queues shared caps for the tax year on screen, and shows one before it has synced', async () => {
    api.getDocumentOverview.mockResolvedValue({ ...documentOverview, currentTaxYear: 2026, sharedCaps: [] })
    const queueMutation = vi.fn()
    const view = (operations: QueuedOp[]) => (
      <AppSyncContext.Provider value={{ queueMutation, operations } as never}><DocumentsView /></AppSyncContext.Provider>
    )
    const { rerender } = render(view([]))
    fireEvent.click(await screen.findByRole('button', { name: 'Details for 2026 tax relief' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add shared cap' }))
    fireEvent.change(screen.getByRole('textbox', { name: /^Shared cap/ }), { target: { value: 'Both' } })
    fireEvent.change(screen.getByLabelText(/^Limit \(MYR\)/), { target: { value: '9000' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lifestyle' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Medical' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    const [entity, type, targetId, payload] = queueMutation.mock.calls[0]
    expect([entity, type]).toEqual(['taxReliefSharedCap', 'add'])
    expect(payload).toMatchObject({ name: 'Both', limit: 9000, categoryIds: ['lifestyle', 'medical'], taxYear: 2026 })

    rerender(view([{ id: 'op-1', entity, type, targetId, payload, createdAt: 1, retryCount: 0 }]))
    expect(await screen.findByText(/Up to RM\s?9,000\.00 together · Lifestyle, Medical/)).toBeTruthy()

    // Deleting a relief remembers its cap, so Undo can put it back there.
    fireEvent.click(screen.getByRole('button', { name: 'Delete Medical' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(queueMutation).toHaveBeenLastCalledWith('taxReliefCategory', 'delete', 'medical', expect.objectContaining({
      undoSnapshot: expect.objectContaining({ sharedCapId: targetId }),
    })))
  })
})
