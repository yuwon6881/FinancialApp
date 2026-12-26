import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TaxReliefOverview } from './TaxReliefOverview'
import type { TaxReliefSharedCap, TaxYearReliefSummary } from '../../../types'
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
    isOpen
    onToggle={vi.fn()}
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

describe('tax relief as one line', () => {
  const props = {
    summary: { ...summaryWithDocuments(2), pendingReviewAmount: 300 },
    categories: [category],
    taxYear: CURRENT_YEAR,
    currency: 'MYR',
    isLoading: false,
    onShowReliefDocuments: vi.fn(),
    onAddCategory: vi.fn(async () => undefined),
    onUpdateCategory: vi.fn(async () => undefined),
    onDeleteCategory: vi.fn(async () => undefined),
  }

  it('says what is claimed, and keeps every relief behind the line until it is opened', () => {
    const onToggle = vi.fn()
    const { rerender } = render(<TaxReliefOverview {...props} isOpen={false} onToggle={onToggle} />)

    const line = screen.getByRole('button', { name: `Details for ${CURRENT_YEAR} tax relief` })
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText(/of RM\s?1,000\.00 claimed/)).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Tax relief categories' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Manage limits' })).toBeNull()

    fireEvent.click(line)
    expect(onToggle).toHaveBeenCalledTimes(1)
    rerender(<TaxReliefOverview {...props} isOpen onToggle={onToggle} />)
    expect(screen.getByRole('list', { name: 'Tax relief categories' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Manage limits' })).toBeTruthy()
    expect(screen.getByText(/300\.00 to review/)).toBeTruthy()
  })

  it('never states a claimed total it does not have', () => {
    render(<TaxReliefOverview {...props} summary={null} isOpen={false} onToggle={vi.fn()} />)

    expect(screen.getByText('1 relief set up')).toBeTruthy()
    expect(screen.queryByText(/claimed/)).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('offers the first step directly when no relief is set up', () => {
    render(<TaxReliefOverview {...props} summary={null} categories={[]} isOpen={false} onToggle={vi.fn()} />)

    expect(screen.queryByRole('button', { name: /Details for/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Manage limits' })).toBeTruthy()
  })

  it('holds its place, unfilled, while another year loads', () => {
    render(<TaxReliefOverview {...props} summary={null} categories={[]} isLoading isOpen onToggle={vi.fn()} />)

    expect(screen.getByRole('heading', { name: `${CURRENT_YEAR} tax relief` })).toBeTruthy()
    expect(screen.getByText('Loading tax relief…')).toBeTruthy()
    // Nothing may be added against a year whose reliefs have not arrived.
    expect((screen.getByRole('button', { name: 'Manage limits' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('asks for a look at the amounts read by AI, and says nothing while amounts are hidden', () => {
    const onReview = vi.fn()
    const { rerender } = render(<TaxReliefOverview {...props} isOpen={false} onToggle={vi.fn()} reviewCount={2} onReview={onReview} />)
    expect(screen.getByText('2 amounts to check')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Review' }))
    expect(onReview).toHaveBeenCalledTimes(1)

    rerender(
      <AppPrefsContext.Provider value={{ hideSensitive: true, currency: 'MYR', darkMode: false, formatSensitive: () => '••••' }}>
        <TaxReliefOverview {...props} isOpen={false} onToggle={vi.fn()} reviewCount={2} onReview={onReview} />
      </AppPrefsContext.Provider>,
    )
    expect(screen.queryByText('2 amounts to check')).toBeNull()
    expect(document.body.textContent).not.toMatch(/1,000/)
  })
})

describe('tax relief currency', () => {
  it('caps the claimed total per category and retains the confirmed receipt amount', () => {
    const summary = summaryWithDocuments(2)
    const lifestyle = { ...category, id: 'lifestyle', name: 'Lifestyle' }
    summary.confirmedAmount = 1700
    summary.categories[0].confirmedAmount = 1500
    summary.categories.push({ ...summary.categories[0], ...lifestyle, confirmedAmount: 200 })
    renderOverview({ summary, categories: [category, lifestyle] })

    expect(screen.getByText(/RM\s?1,200/).parentElement?.textContent).toMatch(/1,200\.00 of RM\s?2,000\.00 claimed/)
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
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: ' education ' } })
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
      expect(screen.getByText('Enter a limit greater than zero.')).toBeTruthy()
    })
  })

  it('rejects a limit the backend column cannot hold', async () => {
    const onAddCategory = vi.fn(async () => undefined)
    renderOverview({ onAddCategory })

    openAddForm()
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: 'Lifestyle' } })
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
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: 'Lifestyle' } })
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

        isOpen

        onToggle={vi.fn()}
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

        isOpen

        onToggle={vi.fn()}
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

        isOpen

        onToggle={vi.fn()}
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

          isOpen

          onToggle={vi.fn()}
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

  it('lets next year’s limits be set up early, and names the year a limit comes from', () => {
    render(
      <TaxReliefOverview
        summary={null} categories={[{ ...category, isInherited: true, inheritedFromYear: CURRENT_YEAR }]} taxYear={CURRENT_YEAR + 1}
        maxConfigurableYear={CURRENT_YEAR + 1} currency="MYR" isLoading={false} isOpen onToggle={vi.fn()}
        onShowReliefDocuments={vi.fn()} onAddCategory={vi.fn()} onUpdateCategory={vi.fn()} onDeleteCategory={vi.fn()}
      />,
    )
    expect(screen.getByText(/You can set these limits up now/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    expect(screen.getByText(`From YA ${CURRENT_YEAR}`)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Add category/i })).toBeTruthy()
  })

  it('only shows the limits of a year too old to change', () => {
    render(
      <TaxReliefOverview
        summary={null} categories={[category]} taxYear={CURRENT_YEAR - 8} currency="MYR" isLoading={false} isOpen onToggle={vi.fn()}
        onShowReliefDocuments={vi.fn()} onAddCategory={vi.fn()} onUpdateCategory={vi.fn()} onDeleteCategory={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'View limits' }))
    expect(screen.getByText(/can be edited\./)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Edit/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Add category/i })).toBeNull()
  })

  it('says when documents are filed under no relief the year has', () => {
    renderOverview({ summary: { ...summaryWithDocuments(1), unassignedDocumentCount: 2 } })
    expect(screen.getByText(/2 documents have no relief set up/)).toBeTruthy()
  })
})

describe('shared caps', () => {
  const reliefs = [
    { id: 'serious', name: 'Serious illness', limit: 400 },
    { id: 'dental', name: 'Dental', limit: 100 },
    { id: 'sports', name: 'Sports', limit: 200 },
  ]
  const amounts: Record<string, number> = { serious: 380, dental: 60, sports: 50 }
  const summary: TaxYearReliefSummary = {
    taxYear: CURRENT_YEAR,
    confirmedAmount: 490,
    pendingReviewAmount: 0,
    documentCount: 3,
    categories: reliefs.map(relief => ({
      ...relief, confirmedAmount: amounts[relief.id], pendingReviewAmount: 0, documentCount: 1, pendingReviewCount: 0,
    })),
  }
  const medical: TaxReliefSharedCap = { id: 'cap-1', name: 'Medical', limit: 420, categoryIds: ['serious', 'dental'] }

  const show = (sharedCaps: TaxReliefSharedCap[] | undefined, taxYear = CURRENT_YEAR) => {
    const onSaveSharedCap = vi.fn(async () => undefined)
    const onDeleteSharedCap = vi.fn(async () => undefined)
    render(
      <TaxReliefOverview
        summary={{ ...summary, taxYear }}
        categories={reliefs}
        taxYear={taxYear}
        currency="MYR"
        isLoading={false}
        isOpen
        onToggle={vi.fn()}
        onShowReliefDocuments={vi.fn()}
        onAddCategory={vi.fn(async () => undefined)}
        onUpdateCategory={vi.fn(async () => undefined)}
        onDeleteCategory={vi.fn(async () => undefined)}
        sharedCaps={sharedCaps}
        onSaveSharedCap={onSaveSharedCap}
        onDeleteSharedCap={onDeleteSharedCap}
      />,
    )
    return { onSaveSharedCap, onDeleteSharedCap }
  }

  it('counts no more than the cap, and shows its reliefs under it with the room they really have', () => {
    show([medical])

    // 380 and 60 pass the 420 they share; Sports adds its 50. The limits come to 420 and 200.
    expect(screen.getByText('RM470.00', { normalizer: text => text.replace(/\s/g, '') })).toBeTruthy()
    expect(screen.getByText(/of RM\s?620\.00 claimed/)).toBeTruthy()
    const group = screen.getByTestId('relief-cap-cap-1')
    expect(within(group).getByText(/Shared cap reached/)).toBeTruthy()
    const members = within(group).getByRole('list', { name: 'Reliefs that share Medical' })
    expect(within(members).getAllByRole('listitem')).toHaveLength(2)
    // Dental still has 40 of its own limit, but none of it can be claimed.
    expect(within(screen.getByTestId('relief-row-dental')).getByText(/No room left in the shared cap/)).toBeTruthy()
    expect(within(group).queryByText('Sports')).toBeNull()
  })

  it('adds a cap over the reliefs picked for it', () => {
    const { onSaveSharedCap } = show([])
    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add shared cap' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByText('Give the shared cap a name.')).toBeTruthy()
    expect(screen.getByText('Enter a limit greater than zero.')).toBeTruthy()
    expect(screen.getByText('Choose at least two reliefs that share this limit.')).toBeTruthy()
    expect(onSaveSharedCap).not.toHaveBeenCalled()

    fireEvent.change(screen.getByRole('textbox', { name: /^Shared cap/ }), { target: { value: ' Medical ' } })
    fireEvent.change(screen.getByLabelText(/^Limit \(MYR\)/), { target: { value: '420' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dental' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Serious illness' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(onSaveSharedCap).toHaveBeenCalledWith(null, { name: 'Medical', limit: 420, categoryIds: ['serious', 'dental'] })
  })

  it('changes and removes a cap, and says which reliefs already belong to another', () => {
    const { onSaveSharedCap, onDeleteSharedCap } = show([
      { ...medical, categoryIds: ['serious'] },
      { id: 'cap-2', name: 'Other', limit: 90, categoryIds: ['dental'] },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    expect(screen.getByText(/Up to RM\s?100\.00 · shares Other/)).toBeTruthy()
    // Only Sports is left on its own, and one relief has nothing to share a cap with.
    expect(screen.queryByRole('button', { name: 'Add shared cap' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Edit Medical shared cap' }))
    const taken = screen.getByRole('checkbox', { name: /Dental/ }) as HTMLInputElement
    expect(taken.disabled).toBe(true)
    expect(screen.getByText('In Other')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sports' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSaveSharedCap).toHaveBeenCalledWith('cap-1', { name: 'Medical', limit: 420, categoryIds: ['serious', 'sports'] })

    fireEvent.click(screen.getByRole('button', { name: 'Remove Other shared cap' }))
    expect(onDeleteSharedCap).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(onDeleteSharedCap).toHaveBeenCalledWith('cap-2')
  })

  it('only shows the caps of a year too old to change', () => {
    show([medical], CURRENT_YEAR - 9)
    fireEvent.click(screen.getByRole('button', { name: 'View limits' }))
    expect(screen.getByText(/Up to RM\s?420\.00 together · Serious illness, Dental/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /shared cap/ })).toBeNull()
  })

  it('offers no shared caps while the server has none to offer', () => {
    show(undefined)
    fireEvent.click(screen.getByRole('button', { name: 'Manage limits' }))
    expect(screen.queryByText('Shared caps')).toBeNull()
  })
})
