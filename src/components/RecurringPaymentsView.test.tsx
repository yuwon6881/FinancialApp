import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { APP_LOCATION_CHANGED_EVENT } from '../lib/appLocation'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { RecurringPaymentsView } from './RecurringPaymentsView'
import { AppPrefsContext } from '../contexts/AppContext'

// The bill detail sits beside the list from 1280px; below that it opens as a sheet.
const jsdomWidth = window.innerWidth
beforeAll(() => { window.innerWidth = 1440 })
afterAll(() => { window.innerWidth = jsdomWidth })

vi.mock('./ui/BottomSheet', () => ({
  BottomSheet: ({ isOpen, title, children, footer, onClose }: { isOpen: boolean; title: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; onClose: () => void }) => isOpen ? (
    <div role="dialog">{title}{children}{footer}<span onClick={onClose}>dismiss sheet</span></div>
  ) : null,
}))
vi.mock('./ui/DatePicker', () => ({
  DatePicker: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <input aria-label="billing date" type="date" value={value} onChange={event => onChange(event.target.value)} />
  ),
}))

// Placement is explicit: every bucket needs one open account, with no default to fall back on.
const accounts = ['Essentials', 'Growth', 'Stability', 'Rewards'].map(bucket => ({
  id: `acct-${bucket.toLowerCase()}`,
  name: `${bucket} balance`,
  bucket,
  kind: 'Other',
  remaining: 0,
  isArchived: false,
})) as React.ComponentProps<typeof RecurringPaymentsView>['accounts']

describe('RecurringPaymentsView form', () => {
  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
  })

  it('emits the frequency chosen by the user', () => {
    const onAddPayment = vi.fn()
    render(
      <RecurringPaymentsView
        payments={[]}
        accounts={accounts}
        activeRecurringPayments={[]}
        selectedMonth="Jul"
        selectedYear={2026}
        cycleDay={1}
        onAddPayment={onAddPayment}
        onToggleActive={vi.fn()}
        onDeletePayment={vi.fn()}
        onUpdatePayment={vi.fn()}
        categories={[{ id: 'bills', name: 'Bills' }]}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'New bill' }))
    fireEvent.change(screen.getByLabelText(/Bill name/), { target: { value: 'Insurance' } })
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '120.00' } })
    fireEvent.change(screen.getAllByLabelText('billing date')[0], { target: { value: '2026-07-20' } })
    fireEvent.click(screen.getByRole('combobox', { name: 'Payment frequency' }))
    fireEvent.click(screen.getByRole('option', { name: 'Annually' }))
    fireEvent.click(screen.getByRole('combobox', { name: /How it's paid/ }))
    fireEvent.click(screen.getByRole('option', { name: 'Manual payment' }))
    // Placement is explicit, so the bill has to name the account that pays it.
    fireEvent.click(screen.getByRole('combobox', { name: /Paid from account/ }))
    fireEvent.click(screen.getByRole('option', { name: /Essentials balance/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Add bill' }))

    expect(onAddPayment).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Insurance',
      frequency: 'Annually',
      dueDate: 20,
      startDate: '2026-07-20',
    }))
  })

  it('opens a FAB-requested form while the server privacy preference is pending', async () => {
    const renderView = (status: 'pending' | 'resolved') => (
      <AppPrefsContext.Provider value={{
        hideSensitive: true,
        sensitivePreferenceStatus: status,
        currency: 'USD',
        darkMode: false,
        formatSensitive: () => '•••',
      }}>
        <RecurringPaymentsView
          payments={[]}
          accounts={accounts}
          activeRecurringPayments={[]}
          selectedMonth="Jul"
          selectedYear={2026}
          cycleDay={1}
          onAddPayment={vi.fn()}
          onToggleActive={vi.fn()}
          onDeletePayment={vi.fn()}
          onUpdatePayment={vi.fn()}
          categories={[{ id: 'bills', name: 'Bills' }]}
          hideSensitive
          autoOpenAddForm
        />
      </AppPrefsContext.Provider>
    )

    const { rerender } = render(renderView('pending'))
    await waitFor(() => expect(screen.getByLabelText(/Bill name/)).toBeTruthy())

    rerender(renderView('resolved'))
    await waitFor(() => expect(screen.queryByPlaceholderText('e.g. Netflix, Spotify')).toBeNull())
  })

  it('triggers onLoadLoans on mount even when active tab is recurring', () => {
    const onLoadLoans = vi.fn().mockResolvedValue([])
    render(
      <RecurringPaymentsView
        payments={[]}
        accounts={accounts}
        activeRecurringPayments={[]}
        selectedMonth="Jul"
        selectedYear={2026}
        cycleDay={1}
        onAddPayment={vi.fn()}
        onToggleActive={vi.fn()}
        onDeletePayment={vi.fn()}
        onUpdatePayment={vi.fn()}
        categories={[{ id: 'bills', name: 'Bills' }]}
        onLoadLoans={onLoadLoans}
      />,
    )

    expect(onLoadLoans).toHaveBeenCalledTimes(1)
  })

  it('opens on Loans when the address names the Loans section', () => {
    window.history.replaceState({}, '', '/plan/loans')
    const sampleLoan = {
      id: 'loan-1',
      name: 'Car Loan',
      recurringPaymentId: 'bill-1',
      openingPrincipal: 10000,
      trackingStartDate: '2026-01-01',
      annualRatePercent: 4.5,
      termPeriods: 48,
      interestMethod: 'ReducingBalance' as const,
      scheduleStatus: 'Complete' as const,
      snapshot: {
        outstandingBalance: 8000,
        scheduledPayment: 250,
        totalScheduledInterest: 1000,
        totalInterestPaid: 200,
        payments: [],
        futureSchedule: [],
      },
    }

    render(
      <RecurringPaymentsView
        payments={[]}
        accounts={accounts}
        activeRecurringPayments={[]}
        selectedMonth="Jul"
        selectedYear={2026}
        cycleDay={1}
        onAddPayment={vi.fn()}
        onToggleActive={vi.fn()}
        onDeletePayment={vi.fn()}
        onUpdatePayment={vi.fn()}
        categories={[{ id: 'bills', name: 'Bills' }]}
        loans={[sampleLoan, { ...sampleLoan, id: 'deleted', isPendingDelete: true, isRecalculating: true }]}
        loanLoadStatus="cached"
      />,
    )

    expect(screen.queryAllByText('Unavailable')).toHaveLength(0)
    // Plan's section row owns the Bills/Loans choice now; the view follows the address.
    expect(screen.getByRole('region', { name: 'Loans' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Recurring bills' })).toBeNull()
    window.history.replaceState({}, '', '/')
  })

  it('clears a category filter when search navigates to a hidden bill', () => {
    const payments = [
      {
        id: 'bill-essential', name: 'Insurance', amount: 120, frequency: 'Monthly' as const,
        category: 'Bills', ledgerCategory: 'Essentials', accountId: 'acct-essentials',
        nextDueDate: '2026-08-20', dueDate: 20, startDate: '2026-01-20', active: true,
        paymentMode: 'Manual' as const,
      },
      {
        id: 'bill-reward', name: 'Streaming', amount: 30, frequency: 'Monthly' as const,
        category: 'Entertainment', ledgerCategory: 'Rewards', accountId: 'acct-rewards',
        nextDueDate: '2026-08-22', dueDate: 22, startDate: '2026-01-22', active: true,
        paymentMode: 'Manual' as const,
      },
    ]
    const baseProps = {
      payments,
      accounts,
      activeRecurringPayments: [],
      selectedMonth: 'Jul',
      selectedYear: 2026,
      cycleDay: 1,
      onAddPayment: vi.fn(),
      onToggleActive: vi.fn(),
      onDeletePayment: vi.fn(),
      onUpdatePayment: vi.fn(),
      categories: [{ id: 'bills', name: 'Bills' }],
    }
    const { rerender } = render(<RecurringPaymentsView {...baseProps} />)

    fireEvent.click(screen.getByRole('button', { name: 'Rewards' }))
    expect(screen.queryByRole('heading', { level: 3, name: 'Insurance' })).toBeNull()

    rerender(<RecurringPaymentsView {...baseProps} highlightedRecurringId="bill-essential" />)
    expect(screen.getByRole('heading', { level: 3, name: 'Insurance' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true')
    // A search result opens its bill beside the list.
    expect(screen.getByRole('complementary', { name: 'Insurance details' })).toBeTruthy()
  })
})

// The reported fault: with the detail panel already showing the next bill, pressing Next on a wide
// screen changed nothing anyone could see.
describe('RecurringPaymentsView next bill', () => {
  const bill = (id: string, name: string, dueDate: number) => ({
    id, name, amount: -100, frequency: 'Monthly' as const, category: 'Bills', ledgerCategory: 'Essentials',
    accountId: 'acct-essentials', nextDueDate: `2026-07-${dueDate}`, dueDate, startDate: `2026-01-${dueDate}`,
    active: true, paymentMode: 'Manual' as const,
  })
  const due = (id: string, name: string, dueDate: string) => ({
    id: `occ-${id}`, recurringPaymentId: id, name, amount: 100, category: 'Bills', ledgerCategory: 'Essentials',
    dueDate, isPaid: false, isDiscarded: false, status: 'Pending' as const,
  })

  it.each([['wide', 1440], ['narrow', 1024]])('opens the bill on a %s screen, and again after closing it', (_label, width) => {
    window.innerWidth = width
    try {
      render(
        <RecurringPaymentsView
          payments={[bill('gym', 'Gym', 10), bill('phone', 'Phone', 20)]}
          accounts={accounts}
          activeRecurringPayments={[due('gym', 'Gym', '2026-07-10'), due('phone', 'Phone', '2026-07-20')]}
          selectedMonth="Jul"
          selectedYear={2026}
          cycleDay={1}
          onAddPayment={vi.fn()}
          onToggleActive={vi.fn()}
          onDeletePayment={vi.fn()}
          onUpdatePayment={vi.fn()}
          categories={[{ id: 'bills', name: 'Bills' }]}
        />,
      )
      const next = screen.getByRole('button', { name: /^Next\s*Gym/ })
      for (let press = 0; press < 2; press += 1) {
        expect(screen.queryByRole('dialog')).toBeNull()
        fireEvent.click(next)
        expect(screen.getByRole('dialog').textContent).toContain('Gym')
        fireEvent.click(screen.getByText('dismiss sheet'))
      }
      // Picking a row on a wide screen still only fills the panel beside the list.
      fireEvent.click(screen.getByRole('button', { name: 'Show details for Phone' }))
      expect(Boolean(screen.queryByRole('dialog'))).toBe(width < 1280)
    } finally {
      window.innerWidth = 1440
    }
  })
})

describe('RecurringPaymentsView pay early', () => {
  const payment = {
    id: 'bill-essential', name: 'Insurance', amount: -100, frequency: 'Monthly' as const,
    category: 'Bills', ledgerCategory: 'Essentials', accountId: 'acct-essentials',
    nextDueDate: '2099-01-20', dueDate: 20, startDate: '2026-01-20', active: true,
    paymentMode: 'Manual' as const,
  }

  function renderView(overrides: Partial<React.ComponentProps<typeof RecurringPaymentsView>> = {}) {
    return render(
      <RecurringPaymentsView
        payments={[payment]}
        accounts={accounts}
        activeRecurringPayments={[]}
        selectedMonth="Jul"
        selectedYear={2026}
        cycleDay={1}
        onAddPayment={vi.fn()}
        onToggleActive={vi.fn()}
        onDeletePayment={vi.fn()}
        onUpdatePayment={vi.fn()}
        categories={[{ id: 'bills', name: 'Bills' }]}
        {...overrides}
      />,
    )
  }

  // Pay Early only ever targets a future occurrence, and the pending-due list only holds ones due
  // today or earlier -- so the sheet never found the occurrence and quoted the bill's full price.
  // Paying part of a bill early and then opening the sheet again is exactly how that goes wrong.
  it('charges only what is still due after an earlier part payment', async () => {
    const onPayEarly = vi.fn()
    renderView({
      onPayEarly,
      transactions: [{
        id: 'tx-part', date: '2026-07-01', description: 'Insurance', amount: -60,
        category: 'Bills', ledgerCategory: 'Essentials', accountId: 'acct-essentials',
        recurringPaymentId: 'bill-essential', recurringOccurrenceDate: '2099-01-20',
      }] as React.ComponentProps<typeof RecurringPaymentsView>['transactions'],
    })

    fireEvent.click(screen.getByRole('button', { name: 'Pay Early for Insurance' }))
    const payNow = await screen.findByRole('button', { name: /Pay now/ })
    expect(screen.getByText('Already recorded')).toBeTruthy()

    fireEvent.click(payNow)
    await waitFor(() => expect(onPayEarly).toHaveBeenCalledWith('bill-essential', 40, 'acct-essentials', true))
  })

  it('charges the whole bill when nothing has been recorded against the occurrence', async () => {
    const onPayEarly = vi.fn()
    renderView({ onPayEarly, transactions: [] })

    fireEvent.click(screen.getByRole('button', { name: 'Pay Early for Insurance' }))
    const payNow = await screen.findByRole('button', { name: /Pay now/ })
    expect(screen.queryByText('Already recorded')).toBeNull()

    fireEvent.click(payNow)
    await waitFor(() => expect(onPayEarly).toHaveBeenCalledWith('bill-essential', 100, 'acct-essentials', true))
  })
})

describe('RecurringPaymentsView pay early on a bill that moved on', () => {
  const bill = {
    id: 'b1', name: 'Insurance', amount: -100, frequency: 'Monthly' as const, category: 'Bills', ledgerCategory: 'Rewards',
    accountId: 'acct-rewards', nextDueDate: '2099-01-20', dueDate: 20, startDate: '2026-01-20', active: true, paymentMode: 'Manual' as const,
  }
  const view = (payments: Array<typeof bill & { nextPaidAmount?: number; nextAccountId?: string }>, onPayEarly = vi.fn()) => (
    <RecurringPaymentsView
      payments={payments} accounts={accounts} activeRecurringPayments={[]} selectedMonth="Jul" selectedYear={2026} cycleDay={1}
      onAddPayment={vi.fn()} onToggleActive={vi.fn()} onDeletePayment={vi.fn()} onUpdatePayment={vi.fn()}
      categories={[{ id: 'bills', name: 'Bills' }]} onPayEarly={onPayEarly}
    />
  )

  it('quotes the rest of a part paid bill and pays it from the account it was started in', async () => {
    const onPayEarly = vi.fn()
    // The first part was paid in a cycle that is not loaded, and the bill has moved bucket since.
    render(view([{ ...bill, nextPaidAmount: 30, nextAccountId: 'acct-essentials' }], onPayEarly))
    fireEvent.click(screen.getByRole('button', { name: 'Pay Early for Insurance' }))
    expect(await screen.findByText('Essentials balance')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Pay now/ }))
    await waitFor(() => expect(onPayEarly).toHaveBeenCalledWith('b1', 70, 'acct-essentials', true))
  })

  it.each([
    ['was paid on another device', { nextDueDate: '2099-02-20' }],
    ['now costs something else', { amount: -120 }],
    ['was paused', { active: false }],
  ])('records nothing when the bill %s while the sheet was open', async (_what, change) => {
    const onPayEarly = vi.fn()
    const { rerender } = render(view([bill], onPayEarly))
    fireEvent.click(screen.getByRole('button', { name: 'Pay Early for Insurance' }))
    rerender(view([{ ...bill, ...change }], onPayEarly))

    fireEvent.click(await screen.findByRole('button', { name: /Pay now/ }))
    expect(await screen.findByText(/This bill changed while it was open/)).toBeTruthy()
    expect(onPayEarly).not.toHaveBeenCalled()
  })
})

// The navigation rail treats Recurring Bills and Loans as two destinations and reads which one is
// showing from the address. A tab switch that only moved local state left the rail pointing at the
// section the reader had just left, and a reload reopened the wrong tab.
describe('RecurringPaymentsView addressing', () => {
  it('follows the address between Bills and Loans', () => {
    window.history.replaceState({}, '', '/plan/bills')

    render(
      <RecurringPaymentsView
        payments={[]}
        accounts={accounts}
        activeRecurringPayments={[]}
        selectedMonth="Jul"
        selectedYear={2026}
        cycleDay={1}
        onAddPayment={vi.fn()}
        onToggleActive={vi.fn()}
        onDeletePayment={vi.fn()}
        onUpdatePayment={vi.fn()}
        categories={[{ id: 'bills', name: 'Bills' }]}
      />,
    )

    expect(screen.getByRole('region', { name: 'Recurring bills' })).toBeTruthy()

    act(() => {
      window.history.replaceState({}, '', '/plan/loans')
      window.dispatchEvent(new Event(APP_LOCATION_CHANGED_EVENT))
    })
    expect(screen.getByRole('region', { name: 'Loans' })).toBeTruthy()

    act(() => {
      window.history.replaceState({}, '', '/plan/bills')
      window.dispatchEvent(new Event(APP_LOCATION_CHANGED_EVENT))
    })
    expect(screen.getByRole('region', { name: 'Recurring bills' })).toBeTruthy()
    window.history.replaceState({}, '', '/')
  })
})
