import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LedgerAccount, PendingNotification } from '../types'
import { PendingSubscriptionsModal } from './PendingSubscriptionsModal'

vi.mock('./ui/BottomSheet', () => ({
  BottomSheet: ({
    isOpen,
    children,
    footer,
    backdropClassName,
    panelClassName,
  }: {
    isOpen: boolean
    children: React.ReactNode
    footer?: React.ReactNode
    backdropClassName?: string
    panelClassName?: string
  }) =>
    isOpen
      ? <div data-testid="sheet" data-backdrop-class={backdropClassName} data-panel-class={panelClassName}>{children}{footer}</div>
      : null,
}))

vi.mock('./ui/DatePicker', () => ({
  DatePicker: ({ value }: { value: string }) => <span>{value}</span>,
}))

describe('PendingSubscriptionsModal', () => {
  const notification: PendingNotification = {
    id: 'household-Jul-2026',
    recurringPaymentId: 'household',
    name: 'Household',
    amount: 870,
    category: 'HouseHold',
    ledgerCategory: 'Stability',
    billingDate: '2026-07-28',
    year: 2026,
    month: 7,
    cycleLabel: 'Jul 28th ~ Aug 27th, 2026',
  }

  const renderModal = (overrides: Partial<React.ComponentProps<typeof PendingSubscriptionsModal>> = {}) => {
    const props: React.ComponentProps<typeof PendingSubscriptionsModal> = {
      isOpen: true,
      pendingNotifications: [notification],
      currency: 'MYR',
      hideSensitive: false,
      onClose: vi.fn(),
      onConfirmSubscription: vi.fn(),
      onDiscardSubscription: vi.fn(),
      onRemoveSubscription: vi.fn(),
      ...overrides,
    }
    render(
      <PendingSubscriptionsModal {...props} />,
    )
    return props
  }

  it('compares and closes a lower variable bill even for automatic deductions', () => {
    const due = { ...notification, paymentMode: 'AutoDeduct' as const }
    const { onConfirmSubscription } = renderModal({ pendingNotifications: [due], bills: [{
      ...due, id: due.recurringPaymentId, amountMode: 'Average', frequency: 'Monthly', active: true,
      accountId: 'main', nextDueDate: due.billingDate, dueDate: 28, startDate: '2026-01-28',
      recentBills: { '2026-06-28': 900, '2026-05-28': 800 },
    }] })
    fireEvent.change(screen.getByLabelText('Actual bill amount'), { target: { value: '750' } })
    expect(screen.getByText(/150.00 lower/)).toBeTruthy()
    expect(screen.getByText(/100.00 lower/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Paid' }))
    expect(onConfirmSubscription).toHaveBeenCalledWith(due, due.billingDate, 750, true)
  })

  it('shows confirmation progress and prevents duplicate actions', () => {
    const { onConfirmSubscription } = renderModal()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('RM 870.00')).toBeTruthy()
    expect(screen.queryByLabelText('Amount paid')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Paid' }))

    expect(onConfirmSubscription).toHaveBeenCalledWith(notification, '2026-07-28', undefined)
    expect(screen.getByRole('button', { name: /Confirming/ }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Discard' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Remove' }).hasAttribute('disabled')).toBe(true)
  })

  it('uses a wider mobile sheet and a centered full-row confirm action', () => {
    renderModal()

    const sheet = screen.getByTestId('sheet')
    expect(sheet.getAttribute('data-backdrop-class')).toContain('max-sm:p-2')
    expect(sheet.getAttribute('data-panel-class')).toContain('max-sm:p-4')
    const confirm = screen.getByRole('button', { name: 'Confirm Paid' })
    expect(confirm.className).toContain('col-span-2')
    expect(confirm.className).toContain('justify-center')
  })

  it('offers bill review actions without an automatic-open preference', () => {
    renderModal()

    expect(screen.queryByRole('switch', { name: /notify bills/i })).toBeNull()
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('shows discard progress and prevents duplicate actions', () => {
    const { onDiscardSubscription } = renderModal()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))

    expect(onDiscardSubscription).toHaveBeenCalledOnce()
    expect(screen.getByRole('button', { name: /Discarding/ }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Confirm Paid' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Remove' }).hasAttribute('disabled')).toBe(true)
  })

  it('delegates removal to confirmation dialog without locking actions prematurely', () => {
    const { onRemoveSubscription } = renderModal()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))

    expect(onRemoveSubscription).toHaveBeenCalledWith('household')
  })

  it('resets input and action state when a partial payment is confirmed', () => {
    const { onConfirmSubscription } = renderModal()
    const toggle = screen.getByRole('switch', { name: 'Pay partial amount for Household' })
    fireEvent.click(toggle)

    const input = screen.getByLabelText('Amount paid')
    fireEvent.change(input, { target: { value: '500' } })
    const partPaymentSummary = screen.getByRole('status')
    expect(partPaymentSummary.textContent).toContain('500.00')
    expect(partPaymentSummary.textContent).toContain('370.00 remains due')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Paid' }))

    expect(onConfirmSubscription).toHaveBeenCalledWith(notification, '2026-07-28', 500)
    expect(screen.getByRole('button', { name: 'Confirm Paid' }).hasAttribute('disabled')).toBe(false)
    expect(screen.queryByLabelText('Amount paid')).toBeNull()
    expect(toggle.getAttribute('aria-checked')).toBe('false')
  })

  it('blocks an invalid nonblank amount without blocking discard or remove', () => {
    renderModal()
    fireEvent.click(screen.getByRole('switch', { name: 'Pay partial amount for Household' }))

    const input = screen.getByLabelText('Amount paid')
    fireEvent.change(input, { target: { value: '0' } })

    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(/Enter an amount greater than zero/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirm Paid' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Discard' }).hasAttribute('disabled')).toBe(false)
    expect(screen.getByRole('button', { name: 'Remove' }).hasAttribute('disabled')).toBe(false)
  })

  it('blocks a partial amount that is greater than or equal to the full bill amount', () => {
    const { onConfirmSubscription } = renderModal()
    fireEvent.click(screen.getByRole('switch', { name: 'Pay partial amount for Household' }))

    const input = screen.getByLabelText('Amount paid')

    // Equal to full amount
    fireEvent.change(input, { target: { value: '870' } })
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(/Part payment must be less than RM 870\.00/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirm Paid' }).hasAttribute('disabled')).toBe(true)

    // Greater than full amount
    fireEvent.change(input, { target: { value: '1000' } })
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText(/Part payment must be less than RM 870\.00/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Confirm Paid' }).hasAttribute('disabled')).toBe(true)

    // Valid partial amount strictly less than full amount
    fireEvent.change(input, { target: { value: '869.99' } })
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(screen.getByRole('status').textContent).toContain('0.01 remains due')
    expect(screen.getByRole('button', { name: 'Confirm Paid' }).hasAttribute('disabled')).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Paid' }))
    expect(onConfirmSubscription).toHaveBeenCalledWith(notification, '2026-07-28', 869.99)
  })

  it('fills a part payment from a quick fraction without reaching the full total', () => {
    const { onConfirmSubscription } = renderModal()
    fireEvent.click(screen.getByRole('switch', { name: 'Pay partial amount for Household' }))

    fireEvent.click(screen.getByRole('button', { name: '50%' }))
    expect((screen.getByLabelText('Amount paid') as HTMLInputElement).value).toBe('435.00')
    expect(screen.getByRole('button', { name: '50%' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('status').textContent).toContain('435.00 remains due')
    expect(screen.getByRole('progressbar', { name: /paid now/ }).getAttribute('aria-valuenow')).toBe('50')

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Paid' }))
    expect(onConfirmSubscription).toHaveBeenCalledWith(notification, '2026-07-28', 435)
  })

  it('reverts to full payment when the partial payment switch is turned off', () => {
    const { onConfirmSubscription } = renderModal()
    const toggle = screen.getByRole('switch', { name: 'Pay partial amount for Household' })
    fireEvent.click(toggle)

    const input = screen.getByLabelText('Amount paid')
    fireEvent.change(input, { target: { value: '300' } })
    expect(screen.getByRole('status').textContent).toContain('300.00')

    fireEvent.click(toggle)
    expect(screen.queryByLabelText('Amount paid')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Paid' }))
    expect(onConfirmSubscription).toHaveBeenCalledWith(notification, '2026-07-28', undefined)
  })

  it('keeps the full-payment summary private while sensitive mode is active', () => {
    renderModal({ hideSensitive: true })

    expect(screen.queryByRole('status')).toBeNull()
    expect(document.body.textContent).not.toContain('870.00')
    expect((screen.getByRole('switch', { name: 'Pay partial amount for Household' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('offers no part payment for an auto-deduct bill, which the server would reject', () => {
    renderModal({ pendingNotifications: [{ ...notification, paymentMode: 'AutoDeduct' }] })

    expect(screen.queryByRole('switch', { name: /Pay partial amount/i })).toBeNull()
    expect(screen.queryByText('Pay partial amount')).toBeNull()
  })

  it('blocks Discard once part of the bill has been paid, and says why', () => {
    const props = renderModal({
      pendingNotifications: [{ ...notification, status: 'PartiallyPaid', paidAmount: 200 }],
    })

    const discard = screen.getByRole('button', { name: /Discard/ }) as HTMLButtonElement
    expect(discard.disabled).toBe(true)
    expect(discard.title).toMatch(/already been paid/i)
    fireEvent.click(discard)
    expect(props.onDiscardSubscription).not.toHaveBeenCalled()
  })

  it('shows the debiting account name from the occurrence or parent bill', () => {
    const accounts: LedgerAccount[] = [
      { id: 'acc-occ', name: 'Maybank Savings', bucket: 'Stability', kind: 'Cash', isArchived: false, remaining: 1000, createdAt: '', updatedAt: '' },
      { id: 'acc-bill', name: 'CIMB Everyday', bucket: 'Essentials', kind: 'Cash', isArchived: false, remaining: 500, createdAt: '', updatedAt: '' },
    ]
    const second: PendingNotification = { ...notification, id: 'internet-Jul-2026', recurringPaymentId: 'internet', name: 'Internet', accountId: null }
    renderModal({
      accounts,
      pendingNotifications: [{ ...notification, accountId: 'acc-occ' }, second],
      bills: [{
        ...second, id: 'internet', amountMode: 'Fixed', frequency: 'Monthly', active: true,
        paymentMode: 'Manual', accountId: 'acc-bill', nextDueDate: second.billingDate, dueDate: 28, startDate: '2026-01-28',
      }],
    })

    expect(screen.getByText('Maybank Savings')).toBeTruthy()
    expect(screen.getByText('CIMB Everyday')).toBeTruthy()
  })

  it('shows an inline sensitive-mode notice with Unhide action without adding a status role', () => {
    const onRevealSensitive = vi.fn()
    renderModal({ hideSensitive: true, onRevealSensitive })

    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText(/Amounts are hidden\. Unhide balances to confirm, skip, or remove bills\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Unhide' }))
    expect(onRevealSensitive).toHaveBeenCalledOnce()
  })

  it('confirms multiple fixed bills in one batch while skipping variable and partial bills', () => {
    const fixedTwo: PendingNotification = {
      ...notification,
      id: 'internet-Jul-2026',
      recurringPaymentId: 'internet',
      name: 'Internet',
      amount: 120,
    }
    const variable: PendingNotification = {
      ...notification,
      id: 'power-Jul-2026',
      recurringPaymentId: 'power',
      name: 'Electricity',
      amount: 95,
    }
    const { onConfirmSubscription } = renderModal({
      pendingNotifications: [notification, fixedTwo, variable],
      bills: [
        {
          ...variable, id: 'power', amountMode: 'Average', frequency: 'Monthly', active: true,
          paymentMode: 'Manual', accountId: 'main', nextDueDate: variable.billingDate, dueDate: 28, startDate: '2026-01-28',
        },
      ],
    })

    expect(screen.getByRole('button', { name: 'Confirm all fixed (2)' })).toBeTruthy()

    // Marking one fixed bill partial leaves only 1 eligible fixed bill, hiding batch confirm.
    fireEvent.click(screen.getByRole('switch', { name: 'Pay partial amount for Household' }))
    expect(screen.queryByRole('button', { name: /Confirm all fixed/ })).toBeNull()

    fireEvent.click(screen.getByRole('switch', { name: 'Pay partial amount for Household' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm all fixed (2)' }))

    expect(onConfirmSubscription).toHaveBeenCalledTimes(2)
    expect(onConfirmSubscription).toHaveBeenCalledWith(notification, '2026-07-28', undefined)
    expect(onConfirmSubscription).toHaveBeenCalledWith(fixedTwo, '2026-07-28', undefined)
  })

})
