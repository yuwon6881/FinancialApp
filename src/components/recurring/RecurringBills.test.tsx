import React from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { RecurringBills } from './RecurringBills'
import { RECURRING_PAUSED_LABEL } from '../../lib/push/messages'
import type { ActiveRecurringPayment, RecurringPayment } from '../../types'

// The bill detail sits beside the list from 1280px; below that it opens as a sheet.
const jsdomWidth = window.innerWidth
beforeAll(() => { window.innerWidth = 1440 })
afterAll(() => { window.innerWidth = jsdomWidth })

const basePayment: RecurringPayment = {
  id: 'rp-1',
  name: 'Netflix',
  amount: -15,
  frequency: 'Monthly',
  category: 'Entertainment',
  ledgerCategory: 'Essentials',
  accountId: 'acct-essentials',
  nextDueDate: '2099-01-20',
  dueDate: 20,
  startDate: '2026-01-20',
  active: true,
  paymentMode: 'Manual',
}

const noop = () => {}

type BillsProps = React.ComponentProps<typeof RecurringBills>

// The page owns which bill is open, so the summary card can open one too.
function Bills({ payments, ...overrides }: Partial<BillsProps> & { payments: RecurringPayment[] }) {
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  return (
    <RecurringBills
      payments={payments}
      occurrences={[]}
      totalCount={payments.length}
      viewKey="test"
      selectedId={selectedId}
      onSelect={setSelectedId}
      hideSensitive={false}
      formatSensitive={val => `$${val.toFixed(2)}`}
      isPaymentSyncing={() => false}
      isPaymentDeleting={() => false}
      onToggleActive={noop}
      onDeletePayment={noop}
      onEditPayment={noop}
      globalPushEnabled
      {...overrides}
    />
  )
}

const renderCards = (payments: RecurringPayment[], overrides: Partial<BillsProps> = {}) =>
  render(<Bills payments={payments} {...overrides} />)

it('moves a bill on to overdue when the page is left open past midnight', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-08-20T15:59:50Z'))
  try {
    const { unmount } = renderCards([{ ...basePayment, nextDueDate: '2026-08-20' }])
    expect(screen.getAllByText('Due today').length).toBeGreaterThan(0)
    act(() => vi.advanceTimersByTime(30_000))
    expect(screen.queryByText('Due today')).toBeNull()
    expect(screen.getAllByText('Due yesterday').length).toBeGreaterThan(0)
    unmount()
  } finally {
    vi.useRealTimers()
  }
})

it('brings back a bill skipped this cycle from its own details', () => {
  const onUndoSkip = vi.fn()
  const skipped: ActiveRecurringPayment = {
    id: 'occ', recurringPaymentId: 'rp-1', name: 'Netflix', amount: 15, category: 'Entertainment', ledgerCategory: 'Essentials',
    dueDate: '2098-12-20', isPaid: false, isDiscarded: true, status: 'Discarded', skipTransactionId: 'skip-1',
  }
  const { rerender } = renderCards([basePayment], { occurrences: [skipped], onUndoSkip })
  fireEvent.click(screen.getAllByRole('button', { name: /Netflix/ })[0])
  fireEvent.click(screen.getByRole('button', { name: /^Undo skip of Netflix/ }))
  expect(onUndoSkip).toHaveBeenCalledExactlyOnceWith(skipped)

  // Skipped before the app could say how to take it back.
  rerender(<Bills payments={[basePayment]} occurrences={[{ ...skipped, skipTransactionId: undefined }]} onUndoSkip={onUndoSkip} />)
  expect(screen.queryByRole('button', { name: /^Undo skip/ })).toBeNull()
})

describe('RecurringBills reminder controls', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  it('starts a never-configured payment with the reminder off and no visible editor', () => {
    renderCards([basePayment])
    const toggle = screen.getByRole('switch', { name: 'Turn on payment reminder for Netflix' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByRole('radiogroup', { name: 'Reminder frequency for Netflix' })).toBeNull()
  })

  it('enables the reminder with the Once/1-day defaults the server stores', () => {
    const onUpdateReminder = vi.fn()
    renderCards([basePayment], { onUpdateReminder })
    fireEvent.click(screen.getByRole('switch', { name: 'Turn on payment reminder for Netflix' }))
    expect(screen.getByRole('button', { name: 'Save Reminder' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save Reminder' }))
    expect(onUpdateReminder).toHaveBeenCalledWith('rp-1', { enabled: true, mode: 'Once', leadDays: 1 })
  })

  it('shows the editor with mode/lead chips and a live preview once a reminder is enabled', () => {
    const configured: RecurringPayment = { ...basePayment, reminderEnabled: true, reminderMode: 'Once', reminderLeadDays: 7 }
    renderCards([configured])

    expect(screen.getByRole('radio', { name: 'Once' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Daily' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('radio', { name: '7d' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText("One reminder 7 days before it's due.")).toBeTruthy()
  })

  it('switches to Daily mode while preserving the current lead days on save', () => {
    const onUpdateReminder = vi.fn()
    const configured: RecurringPayment = { ...basePayment, reminderEnabled: true, reminderMode: 'Once', reminderLeadDays: 2 }
    renderCards([configured], { onUpdateReminder })

    fireEvent.click(screen.getByRole('radio', { name: 'Daily' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save Reminder' }))
    expect(onUpdateReminder).toHaveBeenCalledWith('rp-1', { enabled: true, mode: 'Daily', leadDays: 2 })
  })

  it('changes the lead time when a different chip is clicked and saved', () => {
    const onUpdateReminder = vi.fn()
    const configured: RecurringPayment = { ...basePayment, reminderEnabled: true, reminderMode: 'Once', reminderLeadDays: 3 }
    renderCards([configured], { onUpdateReminder })

    fireEvent.click(screen.getByRole('radio', { name: '1d' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save Reminder' }))
    expect(onUpdateReminder).toHaveBeenCalledWith('rp-1', { enabled: true, mode: 'Once', leadDays: 1 })
  })

  it('dims the editor and shows the exact paused notice when push is globally off', () => {
    const configured: RecurringPayment = { ...basePayment, reminderEnabled: true }
    renderCards([configured], { globalPushEnabled: false })

    expect(screen.getByText(RECURRING_PAUSED_LABEL)).toBeTruthy()
    expect((screen.getByRole('radio', { name: 'Once' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('radio', { name: '3d' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not show the paused notice for a payment whose reminder is off', () => {
    renderCards([basePayment], { globalPushEnabled: false })
    expect(screen.queryByText(RECURRING_PAUSED_LABEL)).toBeNull()
  })

  it('renders an ended payment as ended and disables its reminder controls', () => {
    const ended: RecurringPayment = {
      ...basePayment,
      endDate: '2000-01-01',
      reminderEnabled: true,
    }
    renderCards([ended])

    expect(screen.getByText('Ended')).toBeTruthy()
    expect((screen.getByRole('switch', { name: 'Turn off payment reminder for Netflix' }) as HTMLButtonElement).disabled).toBe(true)
    // An ended bill is filed with the paused ones, saying when it stopped.
    const paused = screen.getByRole('region', { name: /Paused/ })
    expect(within(paused).getByText(/Ended (Jan 1|1 Jan),? 2000/)).toBeTruthy()
  })
})

describe('RecurringBills pay early', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  it('offers Pay Early for an active subscription whose next due date is in the future', () => {
    const onRequestPayEarly = vi.fn()
    renderCards([basePayment], { onRequestPayEarly })
    fireEvent.click(screen.getByRole('button', { name: /Pay Early/ }))
    expect(onRequestPayEarly).toHaveBeenCalledWith('rp-1')
  })

  it('hides Pay Early once the subscription is due or overdue', () => {
    const dueToday: RecurringPayment = { ...basePayment, nextDueDate: '1999-01-01' }
    renderCards([dueToday])
    expect(screen.queryByRole('button', { name: /Pay Early/ })).toBeNull()
  })

  it('hides Pay Early for a paused (inactive) subscription', () => {
    const inactive: RecurringPayment = { ...basePayment, active: false }
    renderCards([inactive])
    expect(screen.queryByRole('button', { name: /Pay Early/ })).toBeNull()
  })

  it('hides Pay Early for an auto deducted subscription', () => {
    const autoDeducted: RecurringPayment = { ...basePayment, paymentMode: 'AutoDeduct' }
    renderCards([autoDeducted])
    expect(screen.queryByRole('button', { name: /Pay Early/ })).toBeNull()
  })
})

describe('RecurringBills payment mode', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  // The card has to say which mode it is, otherwise an auto-deducted bill just looks like a card
  // whose Pay Early button went missing.
  it('states how a manual subscription is paid', () => {
    renderCards([basePayment])
    expect(screen.getByText('Manual payment')).toBeTruthy()
  })

  it('states how an auto deducted subscription is paid', () => {
    renderCards([{ ...basePayment, paymentMode: 'AutoDeduct' }])
    expect(screen.getByText('Auto deduct')).toBeTruthy()
  })
})

describe('RecurringBills loan links', () => {
  it('identifies the linked loan and keeps delete visible but disabled', () => {
    const onDeletePayment = vi.fn()
    const onNavigateToLoan = vi.fn()
    renderCards([{
      ...basePayment,
      linkedLoanId: 'loan-home',
      linkedLoanName: 'Home loan',
    }], { onDeletePayment, onNavigateToLoan })

    expect(screen.getByText('Linked to Home loan')).toBeTruthy()
    const linkedLoan = screen.getByRole('link', { name: 'View linked loan: Home loan' })
    expect(linkedLoan.getAttribute('href')).toBe('/recurring?loan=loan-home')
    fireEvent.click(linkedLoan)
    expect(onNavigateToLoan).toHaveBeenCalledWith('loan-home')

    const deleteButton = screen.getByRole('button', { name: 'Delete Netflix' }) as HTMLButtonElement
    expect(deleteButton.disabled).toBe(true)
    expect(deleteButton.title).toContain('Home loan')
    fireEvent.click(deleteButton)
    expect(onDeletePayment).not.toHaveBeenCalled()
  })
})

describe('RecurringBills highlight-on-navigation', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  it('scrolls the targeted card into view and clears the highlight afterwards', async () => {
    vi.useFakeTimers()
    const onClearHighlight = vi.fn()
    renderCards([basePayment], { highlightedId: 'rp-1', onClearHighlight })

    const card = document.getElementById('recur-card-rp-1')!
    await vi.advanceTimersByTimeAsync(350)
    expect(card.classList.contains('search-target-highlight')).toBe(true)

    await vi.advanceTimersByTimeAsync(2600)
    expect(onClearHighlight).toHaveBeenCalled()
    vi.useRealTimers()
  })
})

const occurrence = (overrides: Partial<ActiveRecurringPayment>): ActiveRecurringPayment => ({
  id: 'occ', recurringPaymentId: 'rp-1', name: 'Netflix', amount: 15, category: 'Entertainment',
  ledgerCategory: 'Essentials', dueDate: '2026-10-20', isPaid: false, isDiscarded: false, status: 'Pending',
  ...overrides,
})

describe('RecurringBills list', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })

  it('groups bills by what needs doing and opens the first one beside the list', () => {
    vi.useFakeTimers({ now: new Date(2026, 9, 9, 12) })
    const bills: RecurringPayment[] = [
      { ...basePayment, id: 'later', name: 'Gym', nextDueDate: '2026-10-25' },
      { ...basePayment, id: 'late', name: 'Power', nextDueDate: '2026-10-02' },
      { ...basePayment, id: 'soon', name: 'Phone', nextDueDate: '2026-10-11' },
      { ...basePayment, id: 'paid', name: 'Water', nextDueDate: '2026-11-05' },
      { ...basePayment, id: 'off', name: 'Old app', active: false },
    ]
    renderCards(bills, {
      occurrences: [
        occurrence({ id: 'o1', recurringPaymentId: 'late', dueDate: '2026-10-02' }),
        occurrence({ id: 'o2', recurringPaymentId: 'soon', dueDate: '2026-10-11' }),
        occurrence({ id: 'o3', recurringPaymentId: 'paid', dueDate: '2026-10-05', status: 'Paid', isPaid: true, paidDate: '2026-10-04' }),
      ],
    })

    const groups = screen.getAllByRole('region').map(region => region.getAttribute('aria-labelledby')).filter(Boolean)
    expect(groups).toEqual(['bill-group-overdue', 'bill-group-due-soon', 'bill-group-paid', 'bill-group-upcoming', 'bill-group-paused'])
    expect(screen.getByText('7 days overdue')).toBeTruthy()
    expect(screen.getByText('Due in 2 days')).toBeTruthy()
    expect(screen.getByText(/Paid (Oct 4|4 Oct)/)).toBeTruthy()

    // The most urgent bill is the one open in the panel.
    expect(screen.getByRole('complementary', { name: 'Power details' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Show details for Water' }))
    const detail = screen.getByRole('complementary', { name: 'Water details' })
    expect(within(detail).getByText('This cycle')).toBeTruthy()
    expect(within(detail).getByText('Paid on')).toBeTruthy()
    vi.useRealTimers()
  })

  it('moves a bill to Paid once its occurrence is settled', () => {
    const bills = [{ ...basePayment, id: 'a', name: 'Gym' }, { ...basePayment, id: 'b', name: 'Phone' }]
    const due = [occurrence({ id: 'o1', recurringPaymentId: 'a' }), occurrence({ id: 'o2', recurringPaymentId: 'b' })]
    const { rerender } = render(<Bills payments={bills} occurrences={due} />)
    expect(screen.queryByRole('region', { name: /^Paid this cycle/ })).toBeNull()

    rerender(<Bills payments={bills} occurrences={[{ ...due[0], status: 'Paid', isPaid: true, paidDate: '2026-10-19' }, due[1]]} />)
    const paidGroup = screen.getByRole('region', { name: /^Paid this cycle/ })
    expect(within(paidGroup).getByRole('button', { name: 'Show details for Gym' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Show details for Gym' })).toHaveLength(1)
  })

  it('puts the toolbar beside the first heading, and keeps it when nothing matches', () => {
    const toolbar = <span>toolbar</span>
    const { rerender } = render(<Bills payments={[basePayment]} toolbar={toolbar} />)
    const heading = screen.getByRole('heading', { level: 2, name: /Not due this cycle/ })
    expect(heading.parentElement?.contains(screen.getByText('toolbar'))).toBe(true)
    expect(screen.getAllByRole('heading', { level: 2, name: /Not due this cycle/ })).toHaveLength(1)

    rerender(<Bills payments={[]} totalCount={1} toolbar={toolbar} />)
    expect(screen.getByText('toolbar')).toBeTruthy()
    expect(screen.getByText('No bills match this filter.')).toBeTruthy()
  })

  it('lists only the bills due on a day picked from the strip', () => {
    const onClearDayFilter = vi.fn()
    renderCards([
      { ...basePayment, id: 'a', name: 'Gym' },
      { ...basePayment, id: 'b', name: 'Phone' },
    ], {
      occurrences: [
        occurrence({ id: 'o1', recurringPaymentId: 'a', dueDate: '2026-10-20' }),
        occurrence({ id: 'o2', recurringPaymentId: 'b', dueDate: '2026-10-22' }),
      ],
      dayFilter: '2026-10-22',
      onClearDayFilter,
    })

    expect(screen.queryByRole('button', { name: 'Show details for Gym' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Show details for Phone' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Show all/ }))
    expect(onClearDayFilter).toHaveBeenCalled()
  })
})

describe('RecurringBills opened from outside the list', () => {
  const bills = [{ ...basePayment, id: 'a', name: 'Gym' }, { ...basePayment, id: 'b', name: 'Phone' }]

  it('shows the bill in a sheet on wide screens, over the panel that already has one', () => {
    const onCloseSheet = vi.fn()
    renderCards(bills, { selectedId: 'a', sheetRequested: true, onCloseSheet })
    const sheet = screen.getByRole('dialog', { name: 'Gym' })
    expect(within(sheet).getByRole('button', { name: 'Edit Gym' })).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onCloseSheet).toHaveBeenCalled()
  })

  it('never puts another bill in the sheet once the one asked for is gone', () => {
    renderCards([bills[1]], { selectedId: 'a', sheetRequested: true })
    expect(screen.getByRole('complementary', { name: 'Phone details' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('RecurringBills below the wide tier', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
    window.innerWidth = 1024
  })
  afterAll(() => { window.innerWidth = 1440 })

  it('opens a bill in a sheet instead of a side panel', () => {
    renderCards([basePayment])
    expect(screen.queryByRole('complementary')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit Netflix' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Show details for Netflix' }))
    const sheet = screen.getByRole('dialog', { name: 'Netflix' })
    expect(within(sheet).getByRole('button', { name: 'Edit Netflix' })).toBeTruthy()
    expect(within(sheet).getByText('Manual payment')).toBeTruthy()
  })
})

describe('RecurringBills paid-from account', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })
  const account = (overrides: Record<string, unknown> = {}) => ({
    id: 'acct-essentials', name: 'Maybank Savings', bucket: 'Essentials', kind: 'Bank', isArchived: false,
    remaining: 0, createdAt: '', updatedAt: '', ...overrides,
  }) as any

  it('names the account the bill is paid from', () => {
    renderCards([basePayment], { accounts: [account()] })
    expect(screen.getByText('Paid from')).toBeTruthy()
    expect(screen.getByText('Maybank Savings')).toBeTruthy()
  })

  it('marks a closed account', () => {
    renderCards([basePayment], { accounts: [account({ isArchived: true })] })
    expect(screen.getByText('(Closed)')).toBeTruthy()
  })

  it('omits the line rather than guessing when the account is not loaded', () => {
    renderCards([basePayment], { accounts: [] })
    expect(screen.queryByText('Paid from')).toBeNull()
  })
})
