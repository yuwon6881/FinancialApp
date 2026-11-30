import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TaxReliefOverview } from './TaxReliefOverview'
import type { TaxYearReliefSummary } from '../../../types'
import { AppPrefsContext } from '../../../contexts/AppContext'

const CURRENT_YEAR = new Date().getFullYear()

const category = {
  id: 'education',
  name: 'Education',
  limit: 1000,
  isInherited: false,
}

interface RenderOptions {
  onAddCategory?: (input: { name: string; limit: number }) => Promise<unknown>
  onDeleteCategory?: (categoryId: string) => Promise<unknown>
  summary?: TaxYearReliefSummary | null
  currency?: string
  categories?: (typeof category)[]
}

const summaryWithDocuments = (documentCount: number): TaxYearReliefSummary => ({
  taxYear: CURRENT_YEAR,
  confirmedAmount: 0,
  pendingReviewAmount: 0,
  documentCount,
  categories: [{
    ...category,
    confirmedAmount: 0,
    pendingReviewAmount: 0,
    documentCount,
    pendingReviewCount: 0,
  }],
})

const renderOverview = ({ onAddCategory, onDeleteCategory, summary = null, currency = 'MYR', categories = [category] }: RenderOptions = {}) => render(
  <TaxReliefOverview
    summary={summary}
    categories={categories}
    taxYear={CURRENT_YEAR}
    currency={currency}
    isLoading={false}
    onShowReliefDocuments={vi.fn()}
    onAddCategory={onAddCategory ?? vi.fn(async () => undefined)}
    onUpdateCategory={vi.fn(async () => undefined)}
    onDeleteCategory={onDeleteCategory ?? vi.fn(async () => undefined)}
  />,
)

const openAddForm = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
  fireEvent.click(screen.getByRole('button', { name: /Add category/i }))
}

function httpError(message: string, status: number): Error {
  const error = new Error(message) as Error & { status?: number }
  error.status = status
  return error
}

describe('tax relief currency', () => {
  it('caps the claimed total per category and retains the confirmed receipt amount', () => {
    const summary = summaryWithDocuments(2)
    const lifestyle = { ...category, id: 'lifestyle', name: 'Lifestyle' }
    summary.confirmedAmount = 1700
    summary.categories[0].confirmedAmount = 1500
    summary.categories.push({ ...summary.categories[0], ...lifestyle, confirmedAmount: 200 })
    renderOverview({ summary, categories: [category, lifestyle] })

    expect(screen.getByText(/RM\s?1,200/).parentElement?.textContent).toMatch(/claimed.*2,000/)
    expect(screen.getByTestId('relief-row-education').textContent).toMatch(/RM\s?1,500/)
  })

  it('shows MYR totals and limits even when the app uses USD', () => {
    const summary = summaryWithDocuments(1)
    summary.confirmedAmount = 600
    summary.categories[0].confirmedAmount = 600
    summary.categories[0].otherCurrencyDocumentCount = 1
    renderOverview({ summary, currency: 'USD' })
    expect(screen.getAllByText(/RM\s?600/).length).toBeGreaterThan(0)
    expect(screen.getByText('1 not in MYR')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: /Add category/i }))
    expect(screen.getByText('Limit (MYR)')).toBeTruthy()
  })
})

describe('TaxReliefOverview category validation', () => {
  it('shows duplicate names inline without calling the add mutation', async () => {
    const onAddCategory = vi.fn(async () => undefined)
    renderOverview({ onAddCategory })

    openAddForm()
    fireEvent.change(screen.getByPlaceholderText('e.g. Education'), { target: { value: ' education ' } })
    fireEvent.change(screen.getByLabelText(/Limit \(MYR\)/), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByText('A category with this name already exists.')).toBeTruthy()
    expect(onAddCategory).not.toHaveBeenCalled()
  })

  it('shows required field errors inline instead of using a toast', async () => {
    renderOverview()

    openAddForm()
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    await waitFor(() => {
      expect(screen.getByText('Category name is required.')).toBeTruthy()
      expect(screen.getByText('Enter a non-negative limit.')).toBeTruthy()
    })
  })

  it('rejects a limit the backend column cannot hold', async () => {
    const onAddCategory = vi.fn(async () => undefined)
    renderOverview({ onAddCategory })

    openAddForm()
    fireEvent.change(screen.getByPlaceholderText('e.g. Education'), { target: { value: 'Lifestyle' } })
    fireEvent.change(screen.getByLabelText(/Limit \(MYR\)/), { target: { value: '99999999999999999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByText('That limit is larger than this tracker supports.')).toBeTruthy()
    expect(onAddCategory).not.toHaveBeenCalled()
  })

  it('routes a server duplicate conflict back onto the name field', async () => {
    const onAddCategory = vi.fn(async () => {
      throw httpError('A category with this name already exists for the selected tax year.', 409)
    })
    renderOverview({ onAddCategory })

    openAddForm()
    fireEvent.change(screen.getByPlaceholderText('e.g. Education'), { target: { value: 'Lifestyle' } })
    fireEvent.change(screen.getByLabelText(/Limit \(MYR\)/), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByText('A category with this name already exists for the selected tax year.')).toBeTruthy()
    expect(onAddCategory).toHaveBeenCalled()
  })
})

describe('TaxReliefOverview category deletion', () => {
  it('blocks deleting a category that still holds documents', async () => {
    const onDeleteCategory = vi.fn(async () => undefined)
    renderOverview({ onDeleteCategory, summary: summaryWithDocuments(3) })

    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Education' }))

    expect(await screen.findByText('Move the 3 documents filed under this category to another one before deleting it.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Delete$/ }))
    expect(onDeleteCategory).not.toHaveBeenCalled()
  })

  it('allows deletion when no documents reference the category', async () => {
    const onDeleteCategory = vi.fn(async () => undefined)
    renderOverview({ onDeleteCategory, summary: summaryWithDocuments(0) })

    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Education' }))
    fireEvent.click(screen.getByRole('button', { name: /^Delete$/ }))

    await waitFor(() => expect(onDeleteCategory).toHaveBeenCalledWith('education'))
  })

  it('shows a server refusal next to the row instead of in a toast', async () => {
    const onDeleteCategory = vi.fn(async () => {
      throw httpError('Move the documents filed under this category to another one before deleting it.', 409)
    })
    renderOverview({ onDeleteCategory, summary: summaryWithDocuments(0) })

    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Education' }))
    fireEvent.click(screen.getByRole('button', { name: /^Delete$/ }))

    expect(await screen.findByText('Move the documents filed under this category to another one before deleting it.')).toBeTruthy()
  })
})

describe('TaxReliefOverview sync status', () => {
  it('marks the category the documents are filtered by, alongside limit reached', () => {
    const summary = summaryWithDocuments(0)
    summary.categories[0].confirmedAmount = 1000

    render(
      <TaxReliefOverview
        summary={summary}
        categories={[category]}
        taxYear={CURRENT_YEAR}
        currency="MYR"
        isLoading={false}
        selectedReliefCategories={['education']}
        onShowReliefDocuments={vi.fn()}
        onAddCategory={vi.fn(async () => undefined)}
        onUpdateCategory={vi.fn(async () => undefined)}
        onDeleteCategory={vi.fn(async () => undefined)}
      />,
    )

    const row = screen.getByText('Education').closest('li')!
    expect(row.getAttribute('data-filtered')).toBe('true')
    expect(row.textContent).toContain('Filtering')
    expect(screen.getByText('Limit reached')).toBeTruthy()
  })

  it('filters the documents through an explicit "n docs" link, not by clicking the bar', () => {
    const onShowReliefDocuments = vi.fn()
    render(
      <TaxReliefOverview
        summary={summaryWithDocuments(3)}
        categories={[category]}
        taxYear={CURRENT_YEAR}
        currency="MYR"
        isLoading={false}
        onShowReliefDocuments={onShowReliefDocuments}
        onAddCategory={vi.fn(async () => undefined)}
        onUpdateCategory={vi.fn(async () => undefined)}
        onDeleteCategory={vi.fn(async () => undefined)}
      />,
    )

    // The row and its bar are plain content now: the old toggle was invisible as a control.
    expect(screen.queryByRole('button', { name: /documents filter/ })).toBeNull()
    fireEvent.click(screen.getByRole('progressbar', { name: 'Education confirmed amount' }))
    expect(onShowReliefDocuments).not.toHaveBeenCalled()

    const link = screen.getByRole('button', { name: 'Show 3 docs in Education' })
    expect(link.textContent).toContain('3 docs')
    fireEvent.click(link)
    expect(onShowReliefDocuments).toHaveBeenCalledWith('education')
  })

  it('offers no documents link for a category with nothing filed under it', () => {
    renderOverview({ summary: summaryWithDocuments(0) })

    expect(screen.queryByRole('button', { name: /docs? in Education/ })).toBeNull()
    expect(screen.getByText('No docs')).toBeTruthy()
  })

  it('shows the shared action wording for queued category mutations', () => {
    render(
      <TaxReliefOverview
        summary={null}
        categories={[{ ...category, isPendingSync: true, pendingSyncOperationId: 'op-sync' }]}
        taxYear={CURRENT_YEAR}
        currency="MYR"
        isLoading={false}
        onShowReliefDocuments={vi.fn()}
        onAddCategory={vi.fn(async () => undefined)}
        onUpdateCategory={vi.fn(async () => undefined)}
        onDeleteCategory={vi.fn(async () => undefined)}
        activeSyncIds={['op-sync']}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    expect(screen.getByRole('status', { name: 'Updating tax relief category…' })).toBeTruthy()
    expect(screen.queryByText('Syncing…')).toBeNull()
  })

  it('shows unsaved draft indicator and ring highlight when category edit values differ from saved', () => {
    renderOverview()

    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))

    // Initially draft matches server category, so no unsaved indicator is shown
    expect(screen.queryByText('Unsaved changes')).toBeNull()

    // Modify the limit input
    fireEvent.change(screen.getByLabelText(/Limit \(MYR\)/), { target: { value: '2000' } })

    expect(screen.getByText('Unsaved changes')).toBeTruthy()
  })
})

describe('TaxReliefOverview sensitive accessibility', () => {
  it('omits exact progress values while amounts are masked', () => {
    const summary = summaryWithDocuments(1)
    summary.categories[0].confirmedAmount = 600
    summary.confirmedAmount = 600

    render(
      <AppPrefsContext.Provider value={{
        hideSensitive: true,
        currency: 'MYR',
        darkMode: false,
        formatSensitive: () => '••••',
      }}>
        <TaxReliefOverview
          summary={summary}
          categories={[category]}
          taxYear={CURRENT_YEAR}
          currency="MYR"
          isLoading={false}
          onShowReliefDocuments={vi.fn()}
          onAddCategory={vi.fn(async () => undefined)}
          onUpdateCategory={vi.fn(async () => undefined)}
          onDeleteCategory={vi.fn(async () => undefined)}
        />
      </AppPrefsContext.Provider>,
    )

    const progress = screen.getByRole('progressbar', { name: 'Education confirmed amount hidden' })
    expect(progress.getAttribute('aria-valuenow')).toBeNull()
    expect(progress.getAttribute('aria-valuemax')).toBeNull()
    expect(progress.getAttribute('aria-valuemin')).toBeNull()
  })

  it('renders other-currency count note on category card and in delete blocked reason', () => {
    const summary: TaxYearReliefSummary = {
      taxYear: CURRENT_YEAR,
      confirmedAmount: 0,
      pendingReviewAmount: 0,
      documentCount: 2,
      categories: [{
        ...category,
        confirmedAmount: 0,
        pendingReviewAmount: 0,
        documentCount: 2,
        pendingReviewCount: 0,
        otherCurrencyDocumentCount: 2,
      }],
    }

    renderOverview({ summary })
    expect(screen.getByText('2 not in MYR')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete Education' }))
    expect(screen.getByRole('alert').textContent).toContain('2 documents (2 in other currencies)')
  })
})
