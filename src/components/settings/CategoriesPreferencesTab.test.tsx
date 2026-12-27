import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TransactionCategory } from '../../types'
import { CategoriesPreferencesTab } from './CategoriesPreferencesTab'

const category = (id: string, name: string, type: TransactionCategory['type']): TransactionCategory =>
  ({ id, name, type } as TransactionCategory)

// Spans all three flow groups so a regroup would be visible, and is deliberately not already in
// group order: `both → inflow → outflow` has to be the grouping's work, not the input's.
const categories = [
  category('c-out', 'Groceries', 'outflow'),
  category('c-both', 'Refunds', 'both'),
  category('c-in', 'Salary', 'inflow'),
]

const makeView = (list: TransactionCategory[]) => ({
  activeSettings: { currency: 'USD' },
  applyingCleanupId: null,
  categoriesOpen: true,
  categoryUsage: null,
  cleanupReviewError: null,
  cleanupReviewOpen: false,
  cleanupSuggestions: null,
  consolidateTargets: {},
  editableCategories: list,
  handleAiCleanupReview: vi.fn(),
  handleApplyCleanupSuggestion: vi.fn(),
  handleDeleteCategory: vi.fn(),
  isCatDeleting: () => false,
  isCatSyncing: () => false,
  isLoadingUsage: false,
  isReviewingCleanup: false,
  RARELY_USED_MAX_COUNT: 2,
  rarelyUsedCategoryCount: 0,
  setCategoriesOpen: vi.fn(),
  setCleanupReviewOpen: vi.fn(),
  setConsolidateTargets: vi.fn(),
  unusedCategoryCount: 0,
  USAGE_LOOKBACK_CYCLES: 3,
  usageError: null,
  visibleCategories: list,
}) as unknown as React.ComponentProps<typeof CategoriesPreferencesTab>['view']

const renderTab = (list: TransactionCategory[], onUpdateCategoryType = vi.fn()) => render(
  <CategoriesPreferencesTab
    view={makeView(list)}
    categoriesList={list}
    hideSensitive={false}
    dashboardData={null}
    onAddCategory={vi.fn()}
    onUpdateCategoryCycleLimit={vi.fn()}
    onUpdateCategoryType={onUpdateCategoryType}
  />,
)

const renderedOrder = () => screen.getAllByRole('group', { name: /^Flow restriction for / })
  .map(group => group.getAttribute('aria-label'))

describe('CategoriesPreferencesTab flow type editing', () => {
  it('paginates the filtered results, resets paging on search or flow change, and keeps flow edits', () => {
    const onUpdate = vi.fn()
    const list = Array.from({ length: 24 }, (_, index) =>
      category(`category-${index}`, `Category ${index}`, index < 12 ? 'both' : 'outflow'),
    )
    renderTab(list, onUpdate)
    const panel = within(screen.getByRole('region', { name: 'Categories' }))
    const pages = within(panel.getByRole('navigation', { name: 'Categories pagination' }))
    expect(panel.getAllByRole('group', { name: /^Flow restriction for / })).toHaveLength(10)
    fireEvent.click(panel.getByRole('button', { name: 'Restrict to money in for Category 0' }))
    fireEvent.click(pages.getByRole('button', { name: '2' }))
    fireEvent.change(panel.getByRole('searchbox', { name: 'Search categories' }), { target: { value: 'Category 2' } })
    expect(panel.getByRole('group', { name: 'Flow restriction for Category 23' })).toBeTruthy()
    expect(panel.queryByRole('navigation')).toBeNull()
    fireEvent.click(panel.getByRole('button', { name: 'Clear category search' }))
    expect(panel.getByRole('group', { name: 'Flow restriction for Category 0' })).toBeTruthy()
    fireEvent.click(pages.getByRole('button', { name: '2' }))
    fireEvent.click(panel.getByRole('combobox', { name: 'Filter transaction categories by flow' }))
    fireEvent.click(screen.getByRole('option', { name: 'Outflow only' }))
    expect(panel.getByRole('group', { name: 'Flow restriction for Category 12' })).toBeTruthy()
    fireEvent.click(panel.getByRole('button', { name: 'Save' }))
    expect(onUpdate).toHaveBeenCalledWith('category-0', 'inflow')
  })

  it('groups rows by saved flow type', () => {
    renderTab(categories)
    expect(renderedOrder()).toEqual([
      'Flow restriction for Refunds',
      'Flow restriction for Salary',
      'Flow restriction for Groceries',
    ])
  })

  it('reaches a specific flow type in one click', () => {
    renderTab(categories)
    const salarySegment = screen.getByRole('button', { name: 'Restrict to money out for Salary' })
    expect(salarySegment.getAttribute('aria-pressed')).toBe('false')

    act(() => salarySegment.click())

    expect(screen.getByRole('button', { name: 'Restrict to money out for Salary' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Restrict to money in for Salary' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('holds the row order still while a flow type is unsaved', () => {
    renderTab(categories)
    const before = renderedOrder()

    // Salary moves from the inflow group to the outflow group only once this is saved.
    act(() => screen.getByRole('button', { name: 'Restrict to money out for Salary' }).click())

    expect(renderedOrder()).toEqual(before)
    expect(screen.getByLabelText('Unsaved flow change')).toBeTruthy()
    expect(screen.getByText(/1 category flow type modified/)).toBeTruthy()
  })

  it('regroups once the saved categories carry the new type', () => {
    const { rerender } = renderTab(categories)
    act(() => screen.getByRole('button', { name: 'Restrict to money out for Salary' }).click())
    expect(renderedOrder()).toEqual([
      'Flow restriction for Refunds',
      'Flow restriction for Salary',
      'Flow restriction for Groceries',
    ])

    const saved = categories.map(c => (c.id === 'c-in' ? category('c-in', 'Salary', 'outflow') : c))
    rerender(
      <CategoriesPreferencesTab
        view={makeView(saved)}
        categoriesList={saved}
        hideSensitive={false}
        dashboardData={null}
        onAddCategory={vi.fn()}
        onUpdateCategoryCycleLimit={vi.fn()}
        onUpdateCategoryType={vi.fn()}
      />,
    )

    expect(renderedOrder()).toEqual([
      'Flow restriction for Refunds',
      'Flow restriction for Groceries',
      'Flow restriction for Salary',
    ])
    expect(screen.queryByLabelText('Unsaved flow change')).toBeNull()
  })

  it('labels the total category count without overlapping the unused and rarely used counts', () => {
    renderTab(categories)
    expect(screen.getByText('3 total')).toBeTruthy()
    expect(screen.queryByText(/active/)).toBeNull()
  })

  it('keeps an unsaved flow choice when the list refreshes in the background', () => {
    const { rerender } = renderTab(categories)
    act(() => screen.getByRole('button', { name: 'Restrict to money out for Salary' }).click())

    const refreshed = categories.map(item => ({ ...item }))
    rerender(
      <CategoriesPreferencesTab
        view={makeView(refreshed)}
        categoriesList={refreshed}
        hideSensitive={false}
        dashboardData={null}
        onAddCategory={vi.fn()}
        onUpdateCategoryCycleLimit={vi.fn()}
        onUpdateCategoryType={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Restrict to money out for Salary' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/1 category flow type modified/)).toBeTruthy()
  })
})
