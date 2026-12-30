import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueuedOp } from '../../../lib/outbox'
import type { VaultDocument } from '../../../types'
import { DocumentReviewSheet } from './DocumentReviewSheet'

vi.mock('../../../contexts/AppContext', () => ({
  useAppPrefs: () => ({ hideSensitive: false, currency: 'MYR' }),
  useAppUi: () => ({ showToast: vi.fn() }),
}))
// The preview is its own component with its own tests; here it only has to occupy its place.
vi.mock('./DocumentPreviewPane', () => ({ DocumentPreviewPane: () => <div data-testid="preview" /> }))

const listDocuments = vi.fn()
vi.mock('../../../lib/api/documents', () => ({
  listDocumentsToReview: async (...args: unknown[]) => (await listDocuments(...args)).items,
  listAllDocumentsForTaxYear: async (...args: unknown[]) => (await listDocuments(...args)).items,
  getTaxReliefCategories: async () => [
    { id: 'dental', name: 'Dental examination', limit: 1000 },
    { id: 'medical', name: 'Medical', limit: 1000 },
  ],
}))

const doc = (id: number, patch: Partial<VaultDocument> = {}): VaultDocument => ({
  id,
  originalFileName: `receipt-${id}.pdf`,
  contentType: 'application/pdf',
  sizeBytes: 1000,
  taxYear: 2026,
  reliefCategory: 'dental',
  amount: 99,
  amountCurrency: 'MYR',
  amountStatus: 'NeedsReview',
  amountConfidence: 0.9,
  uploadedAt: '2026-10-25T00:00:00Z',
  retentionUntil: '2033-12-31T00:00:00Z',
  ...patch,
})

describe('DocumentReviewSheet', () => {
  beforeEach(() => {
    listDocuments.mockReset()
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => { callback(0); return 0 }
  })

  it('walks the unconfirmed amounts one by one, confirming each with Enter', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1), doc(2, { amountStatus: 'Confirmed' }), doc(3, { amount: 40 })], totalCount: 3 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)

    const first = await screen.findByLabelText('Amount for receipt-1.pdf') as HTMLInputElement
    expect(first.value).toBe('99.00')
    expect(screen.getByText('1 of 2')).toBeTruthy()
    fireEvent.keyDown(first, { key: 'Enter' })
    await waitFor(() => expect(saveReview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      { amount: 99, amountCurrency: 'MYR', amountStatus: 'Confirmed' },
    ))

    // The confirmed document is skipped; the next unconfirmed one is already filled in.
    const second = await screen.findByLabelText('Amount for receipt-3.pdf') as HTMLInputElement
    fireEvent.change(second, { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    expect(await screen.findByText('All caught up')).toBeTruthy()
    expect(saveReview).toHaveBeenLastCalledWith(expect.objectContaining({ id: 3 }), expect.objectContaining({ amount: 45 }))
  })

  it('leaves the next receipt alone when Confirm is tapped twice', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
    listDocuments.mockResolvedValue({ items: [doc(1), doc(2, { amount: 40 })], totalCount: 2 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)
    await screen.findByLabelText('Amount for receipt-1.pdf')

    fireEvent.click(screen.getByRole('button', { name: 'Confirm & next' }))
    await screen.findByLabelText('Amount for receipt-2.pdf')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(saveReview).toHaveBeenCalledTimes(1)

    now.mockReturnValue(1_001_000)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('All caught up')).toBeTruthy()
    expect(saveReview).toHaveBeenCalledTimes(2)
    now.mockRestore()
  })

  it('reads an amount typed with a comma or as a sum', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1)], totalCount: 1 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)
    const input = await screen.findByLabelText('Amount for receipt-1.pdf')
    fireEvent.change(input, { target: { value: '1,200.50 + 20' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(saveReview).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amount: 1220.5 })))
  })

  it('keeps the receipt currency when the app currency differs', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1)], totalCount: 1 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="USD" saveReview={saveReview} />)
    const input = await screen.findByLabelText('Amount for receipt-1.pdf')
    expect(screen.getByText('Amount (RM)')).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(saveReview).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amountCurrency: 'MYR' })))
  })

  it('lets the reviewer correct a receipt’s currency before saving', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1)], totalCount: 1 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)
    await screen.findByLabelText('Amount for receipt-1.pdf')

    fireEvent.click(screen.getByRole('combobox', { name: /^Currency for receipt-1.pdf/ }))
    fireEvent.click(screen.getByRole('option', { name: 'Other currency' }))
    expect(screen.getByText('Amount (other currency)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))

    await waitFor(() => expect(saveReview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      { amount: 99, amountCurrency: 'OTHER', amountStatus: 'Confirmed' },
    ))
  })

  it('classifies a receipt with no amount from the app currency, and lets it be changed', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1, { amount: undefined, amountCurrency: 'MYR' })], totalCount: 1 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="USD" saveReview={saveReview} />)
    const input = await screen.findByLabelText('Amount for receipt-1.pdf') as HTMLInputElement
    expect(input.value).toBe('')
    expect(screen.getByText('Amount (other currency)')).toBeTruthy()

    fireEvent.click(screen.getByRole('combobox', { name: /^Currency for receipt-1.pdf/ }))
    fireEvent.click(screen.getByRole('option', { name: 'MYR' }))
    fireEvent.change(input, { target: { value: '120.50' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    await waitFor(() => expect(saveReview).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1 }),
      { amount: 120.5, amountCurrency: 'MYR', amountStatus: 'Confirmed' },
    ))
  })

  it('reviews exactly the documents just uploaded, and lets one be skipped', async () => {
    listDocuments.mockResolvedValue({ items: [doc(5, { amount: null, amountStatus: 'NotFound' }), doc(6)], totalCount: 2 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026, documentIds: [5] }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)

    const input = await screen.findByLabelText('Amount for receipt-5.pdf') as HTMLInputElement
    expect(input.value).toBe('')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(await screen.findByText(/Enter the amount on the receipt/)).toBeTruthy()
    expect(saveReview).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Skip for now' }))
    expect(await screen.findByText(/0 of 1 confirmed/)).toBeTruthy()
  })

  it('leaves out an amount already confirmed on this device but not sent yet', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1), doc(2)], totalCount: 2 })
    const operation = {
      id: 'op-1', entity: 'vaultDocument', type: 'update', targetId: '1', retryCount: 0,
      payload: { amount: 99, amountCurrency: 'MYR', amountStatus: 'Confirmed' },
    } as unknown as QueuedOp
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" operations={[operation]} saveReview={vi.fn()} />)

    expect(await screen.findByLabelText('Amount for receipt-2.pdf')).toBeTruthy()
    expect(screen.getByText('1 of 1')).toBeTruthy()
  })

  it('asks for a relief before confirming, because an amount without one counts towards nothing', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1, { reliefCategory: 'removed-relief' })], totalCount: 1 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)
    const input = await screen.findByLabelText('Amount for receipt-1.pdf')
    expect(await screen.findByText('Relief no longer set up')).toBeTruthy()

    fireEvent.keyDown(input, { key: 'Enter' })

    expect(await screen.findByText('Choose a tax relief category.')).toBeTruthy()
    expect(saveReview).not.toHaveBeenCalled()
  })

  it('refuses an amount larger than the Vault can store', async () => {
    listDocuments.mockResolvedValue({ items: [doc(1)], totalCount: 1 })
    const saveReview = vi.fn().mockResolvedValue(undefined)
    render(<DocumentReviewSheet request={{ taxYear: 2026 }} onClose={vi.fn()} currency="MYR" saveReview={saveReview} />)
    const input = await screen.findByLabelText('Amount for receipt-1.pdf')
    fireEvent.change(input, { target: { value: '99999999999' } })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(await screen.findByText(/Enter an amount up to/)).toBeTruthy()
    expect(saveReview).not.toHaveBeenCalled()
  })
})
