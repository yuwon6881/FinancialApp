import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { availableSearchActions } from '../../lib/search/searchActions'
import { GlobalSearch, type GlobalSearchProps } from './GlobalSearch'
import type { LedgerAccount, Loan, Transaction } from '../../types'

const transaction: Transaction = {
  id: 'tx-1',
  date: '2026-08-04',
  description: 'Coffee beans',
  category: 'Food',
  ledgerCategory: 'Essentials',
  amount: -12.5,
}

const account = {
  id: 'acc-1',
  name: 'Coffee jar',
  bucket: 'Rewards',
  kind: 'Cash',
  isArchived: false,
  remaining: 80,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
} as LedgerAccount

const setup = (overrides: Partial<GlobalSearchProps> = {}) => {
  const props: GlobalSearchProps = {
    isOpen: true,
    onClose: vi.fn(),
    data: { transactions: [transaction], accounts: [account] },
    onOpenResult: vi.fn(),
    onSearchAllCycles: vi.fn(),
    onQueryUsed: vi.fn(),
    recentSearches: [],
    loadingSources: [],
    failedSources: [],
    onRetrySources: vi.fn(),
    initialQuery: '',
    isReplacingShell: false,
    isNewestModal: () => true,
    onShown: vi.fn(),
    formatAmount: value => `RM${Math.abs(value).toFixed(2)}`,
    maskAmounts: false,
    ...overrides,
  }
  render(<GlobalSearch {...props} />)
  return props
}

const type = (value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Search query' }), { target: { value } })

const combobox = () => screen.getByRole('combobox', { name: 'Search query' })
const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init })
const active = () => document.getElementById(combobox().getAttribute('aria-activedescendant') ?? '')
/** The matching rows, by their text: a matched word stands in an element of its own. */
const option = (name: RegExp | string) => screen.getByRole('option', { name })

const actions = availableSearchActions({
  darkMode: false, hideSensitive: false, canToggleSensitive: true, canOpenForms: true, aiConfigured: true, pendingBillCount: 0,
})

describe('GlobalSearch', () => {
  it('offers recent searches, quick actions and places before a query is typed, and picks none of them', () => {
    const props = setup({ recentSearches: ['coffee jar'], data: { transactions: [transaction], accounts: [account], actions } })
    expect(screen.getAllByRole('group').map(group => group.getAttribute('aria-labelledby'))).toHaveLength(3)
    expect(option(/^coffee jar$/)).toBeTruthy()
    expect(option(/^New expense/)).toBeTruthy()
    expect(option(/^Forecast/)).toBeTruthy()
    expect(screen.queryByText('Coffee beans')).toBeNull()

    press('Enter')
    expect(props.onOpenResult).not.toHaveBeenCalled()
    press('ArrowDown')
    expect(active()).toBe(option(/^coffee jar$/))
  })

  it('searches again for a recent search without closing', () => {
    const props = setup({ recentSearches: ['coffee jar'] })
    fireEvent.click(option(/^coffee jar$/))
    expect(props.onClose).not.toHaveBeenCalled()
    expect((combobox() as HTMLInputElement).value).toBe('coffee jar')
    expect(option(/^Coffee jar/)).toBeTruthy()
  })

  it('remembers a query that led to a record, and not one that led to a page', () => {
    const props = setup()
    type('coffee')
    press('Enter')
    expect(props.onQueryUsed).toHaveBeenCalledWith('coffee')
    cleanup()
    const pages = setup()
    type('forecast')
    press('Enter')
    expect(pages.onOpenResult).toHaveBeenCalled()
    expect(pages.onQueryUsed).not.toHaveBeenCalled()
  })

  it('groups matches under plain-language headings', () => {
    setup()
    type('coffee')
    expect(screen.getByText('Transactions in the selected cycle')).toBeTruthy()
    expect(screen.getByText('Accounts')).toBeTruthy()
    expect(option(/^Coffee beans/)).toBeTruthy()
    expect(option(/^Coffee jar/)).toBeTruthy()
  })

  it('opens the highlighted result on Enter and closes', () => {
    const props = setup()
    type('coffee beans')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect(props.onOpenResult).toHaveBeenCalledWith(
      expect.objectContaining({ target: { to: 'transaction', transactionId: 'tx-1', transactionDate: '2026-08-04' } }),
    )
    expect(props.onClose).toHaveBeenCalled()
  })

  it('moves the active option with the arrow keys and reports it to assistive tech', () => {
    setup()
    type('coffee')
    const input = screen.getByRole('combobox', { name: 'Search query' })
    const first = input.getAttribute('aria-activedescendant')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input.getAttribute('aria-activedescendant')).not.toBe(first)
  })

  it('always offers the all-cycles handoff, because only the loaded cycle was searched', () => {
    const props = setup()
    type('mortgage')
    expect(screen.getByText(/no results match/i)).toBeTruthy()
    fireEvent.click(screen.getByText(/search every cycle for/i))
    expect(props.onSearchAllCycles).toHaveBeenCalledWith('mortgage')
  })

  it('cycles Tab through Clear and Try again without leaving the dialog', () => {
    setup({ failedSources: ['loans'] })
    type('coffee')
    const input = screen.getByRole('combobox')
    const clear = screen.getByRole('button', { name: 'Clear search' })
    const retry = screen.getByRole('button', { name: 'Try again' })
    input.focus()
    fireEvent.keyDown(input, { key: 'Tab' })
    expect(document.activeElement).toBe(clear)
    fireEvent.keyDown(clear, { key: 'Tab' })
    expect(document.activeElement).toBe(retry)
    fireEvent.keyDown(retry, { key: 'Tab' })
    expect(document.activeElement).toBe(input)
    fireEvent.keyDown(input, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(retry)
  })

  it('renders amounts through the caller formatter', () => {
    setup()
    type('coffee beans')
    expect(screen.getByText('RM12.50')).toBeTruthy()
  })

  it('stops matching amounts while they are masked, so a query cannot probe a figure', () => {
    setup({ maskAmounts: true, formatAmount: () => '......' })
    type('12.50')
    expect(screen.queryByRole('option', { name: /Coffee beans/ })).toBeNull()
    // The description still matches, and the amount shows only as the mask.
    type('coffee beans')
    expect(option(/^Coffee beans/)).toBeTruthy()
    expect(screen.getByText('......')).toBeTruthy()
  })

  it('renders nothing at all when closed', () => {
    setup({ isOpen: false })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps a masked amount neutral, so the colour cannot disclose the sign the mask withholds', () => {
    setup({ maskAmounts: true, formatAmount: () => '......' })
    type('coffee')
    const masked = screen.getAllByText('......')[0]
    expect(masked.className).not.toContain('text-emerald-600')
    expect(masked.className).toContain('text-foreground')

    cleanup()
    setup({ maskAmounts: false })
    type('coffee')
    // An outflow reads as plain ink: in Lumen, spending is normal and red means "over".
    expect(screen.getByText('RM12.50').className).toContain('text-foreground')
  })

  it('offers what the cap leaves out, by pointer and by key', () => {
    const many = Array.from({ length: 10 }, (_, index) => ({
      ...transaction,
      id: `tx-${index}`,
      description: `Coffee ${index}`,
    }))
    const props = setup({ data: { transactions: many } })
    type('coffee')
    expect(screen.getByText('10 found')).toBeTruthy()
    expect(screen.getAllByRole('option')).toHaveLength(8)
    for (let step = 0; step < 6; step += 1) press('ArrowDown')
    expect(active()).toBe(option('Show 4 more'))
    press('Enter')
    expect(props.onClose).not.toHaveBeenCalled()
    expect(screen.getAllByRole('option')).toHaveLength(11)
    // The pick is now the first of the rows that came in.
    expect(active()?.textContent).toMatch(/^Coffee 6/)

    type('coffe')
    expect(screen.getAllByRole('option')).toHaveLength(8)
    fireEvent.click(option('Show 4 more'))
    expect(screen.getAllByRole('option')).toHaveLength(11)
  })

  it('says loans could not be loaded rather than letting it read as "no loans matched"', () => {
    const props = setup({ failedSources: ['loans', 'vault documents'] })
    type('coffee')
    expect(screen.getByText(/your loans and vault documents could not be loaded/i)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(props.onRetrySources).toHaveBeenCalled()
  })

  it('labels a record that is still waiting to be saved when online or offline', () => {
    setup({ data: { accounts: [{ ...account, isPendingSync: true }] } })
    type('coffee')
    expect(screen.getByTitle('Pending sync for account')).toBeTruthy()
    cleanup()

    const onLineDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'onLine')
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true })
    try {
      setup({ data: { accounts: [{ ...account, isPendingSync: true }] } })
      type('coffee')
      expect(screen.getByTitle('Pending sync for account (offline)')).toBeTruthy()
    } finally {
      if (onLineDescriptor) Object.defineProperty(window.navigator, 'onLine', onLineDescriptor)
      else Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true })
    }
  })

  it('does not colour a debt or a balance as money received', () => {
    const loan = {
      id: 'loan-1', name: 'Coffee machine loan', recurringPaymentId: 'rp', recurringPaymentName: 'Bank',
      openingPrincipal: 900, trackingStartDate: '2026-01-01', annualRatePercent: 0, termPeriods: 12,
      interestMethod: 'ReducingBalance',
      snapshot: { outstandingBalance: 700, scheduledPayment: 75, totalScheduledInterest: 0, totalInterestPaid: 0, payments: [], futureSchedule: [] },
    } as unknown as Loan
    const refund = { ...transaction, id: 'tx-2', description: 'Coffee refund', amount: 9 }
    setup({ data: { loans: [loan], accounts: [account], transactions: [refund] } })
    type('coffee')
    expect(screen.getByText('RM700.00').className).not.toMatch(/text-emerald/)
    expect(screen.getByText('RM80.00').className).not.toMatch(/text-emerald/)
    expect(screen.getByText('RM9.00').className).toMatch(/text-emerald/)
  })

  it('keeps Tab inside the panel instead of leaking focus to the page behind it', () => {
    setup()
    const input = screen.getByRole('combobox', { name: 'Search query' })
    const event = createEvent.keyDown(screen.getByRole('dialog', { name: 'Search' }), { key: 'Tab' })
    fireEvent(screen.getByRole('dialog', { name: 'Search' }), event)
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(input)
  })

  it('jumps to the first and last row with Home and End', () => {
    setup()
    type('coffee')
    const input = screen.getByRole('combobox', { name: 'Search query' })
    fireEvent.keyDown(input, { key: 'End' })
    const last = input.getAttribute('aria-activedescendant')
    fireEvent.keyDown(input, { key: 'Home' })
    expect(input.getAttribute('aria-activedescendant')).toBe('global-search-option-0')
    expect(last).not.toBe('global-search-option-0')
  })

  it('does not close when a drag that started inside the panel releases on the backdrop', () => {
    const props = setup()
    const dialog = screen.getByRole('dialog', { name: 'Search' })
    const backdrop = dialog.parentElement!
    fireEvent.mouseDown(dialog)
    fireEvent.click(backdrop)
    expect(props.onClose).not.toHaveBeenCalled()

    fireEvent.mouseDown(backdrop)
    fireEvent.click(backdrop)
    expect(props.onClose).toHaveBeenCalled()
  })

  it('keeps the active row addressable when a longer query shrinks the list', () => {
    setup()
    type('coffee')
    const dialog = screen.getByRole('dialog', { name: 'Search' })
    const input = screen.getByRole('combobox', { name: 'Search query' })
    fireEvent.keyDown(dialog, { key: 'End' })
    type('coffee beans')
    const active = input.getAttribute('aria-activedescendant')!
    const options = screen.getAllByRole('option').map(option => option.id)
    expect(options).toContain(active)
  })

  it('keeps the arrows, and the page behind out of Tab, when nothing in the panel has focus', () => {
    setup()
    type('coffee')
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).toBe(document.body)
    const first = active()
    press('ArrowDown')
    expect(active()).not.toBe(first)
    expect(document.activeElement).toBe(combobox())

    ;(document.activeElement as HTMLElement).blur()
    press('Tab')
    expect(document.activeElement).toBe(combobox())
  })

  it('takes the arrows back from the Clear button, and leaves Enter on it alone', () => {
    const props = setup()
    type('coffee')
    screen.getByRole('button', { name: 'Clear search' }).focus()
    press('Enter')
    expect(props.onOpenResult).not.toHaveBeenCalled()
    press('ArrowDown')
    expect(document.activeElement).toBe(combobox())
  })

  it('never lets a press inside the panel take focus from the field', () => {
    setup()
    type('coffee')
    const event = createEvent.mouseDown(screen.getByText('Accounts'))
    fireEvent(screen.getByText('Accounts'), event)
    expect(event.defaultPrevented).toBe(true)
    const inField = createEvent.mouseDown(combobox())
    fireEvent(combobox(), inField)
    expect(inField.defaultPrevented).toBe(false)
  })

  it('leaves the keys that edit text to the field', () => {
    setup()
    type('coffee')
    press('ArrowDown')
    const picked = active()
    for (const init of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }]) {
      const event = createEvent.keyDown(combobox(), { key: 'Home', ...init })
      fireEvent(combobox(), event)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(active()).toBe(picked)
  })

  it('leaves every key to whatever opened over it', () => {
    const props = setup({ isNewestModal: () => false })
    type('coffee')
    press('Enter')
    expect(props.onOpenResult).not.toHaveBeenCalled()
  })

  it('marks the words that matched, and nothing hidden', () => {
    setup()
    type('coff')
    expect(Array.from(document.querySelectorAll('mark'), mark => mark.textContent)).toEqual(['Coff', 'Coff'])
    type('12.50')
    expect(screen.getByText('RM12.50').className).toContain('bg-primary/10')
  })

  it('keeps everything that is not an option out of the list of options', () => {
    setup({ failedSources: ['loans'] })
    type('nothing like this')
    const listbox = screen.getByRole('listbox')
    expect(listbox.contains(screen.getByText(/no results match/i))).toBe(false)
    expect(listbox.contains(screen.getByRole('button', { name: 'Try again' }))).toBe(false)
    expect(combobox().getAttribute('aria-expanded')).toBe('true')
    expect(combobox().getAttribute('aria-controls')).toBe(listbox.id)
  })

  describe('scrolling', () => {
    const scrolled = vi.fn()
    beforeEach(() => { Element.prototype.scrollIntoView = scrolled })
    afterEach(() => {
      scrolled.mockReset()
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    })

    it('follows the keys and not the pointer', () => {
      setup()
      type('coffee')
      fireEvent.mouseMove(option(/^Coffee jar/))
      expect(active()).toBe(option(/^Coffee jar/))
      expect(scrolled).not.toHaveBeenCalled()
      press('ArrowDown')
      expect(scrolled).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
    })
  })
})
