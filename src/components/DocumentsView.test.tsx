import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VaultDocument } from '../types'
import { EMPTY_RETENTION_REVIEW } from '../lib/documentRetention'

/**
 * First coverage for the Vault page shell itself. Everything asserted here was previously untested,
 * which is how the retention banner, the staged-category bar and both bulk handlers came to carry
 * the bugs this file now pins.
 */

const api = vi.hoisted(() => ({
  listDocuments: vi.fn(),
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
import { AppSyncContext } from '../contexts/AppContext'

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

  beforeEach(() => {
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
})
