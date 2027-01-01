import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LedgerAccount, PendingNotification, RecurringPayment } from '../../types'
import { BillReviewSheet } from './BillReviewSheet'

vi.mock('../ui/BottomSheet', () => ({
  BottomSheet: ({ isOpen, title, description, children, footer }: Record<'title' | 'description' | 'children' | 'footer', React.ReactNode> & { isOpen: boolean }) =>
    isOpen ? <div role="dialog">{title}{description}{children}{footer}</div> : null,
}))
vi.mock('../ui/DatePicker', () => ({ DatePicker: ({ value }: { value: string }) => <span>{value}</span> }))

const cycleLabel = 'Jul 28th ~ Aug 27th, 2026'
const due = (id: string, name: string, amount: number, over: Partial<PendingNotification> = {}): PendingNotification => ({
  id, recurringPaymentId: `${id}-bill`, name, amount, category: 'Home', ledgerCategory: 'Essentials',
  billingDate: '2026-07-28', year: 2026, month: 7, cycleLabel, ...over,
})
const billFor = (item: PendingNotification, over: Partial<RecurringPayment> = {}): RecurringPayment => ({
  id: item.recurringPaymentId, name: item.name, amount: item.amount, frequency: 'Monthly', category: item.category,
  ledgerCategory: item.ledgerCategory, accountId: 'main', nextDueDate: '2026-08-28', dueDate: 28, startDate: '2026-01-28',
  active: true, paymentMode: 'Manual', amountMode: 'Fixed', ...over,
})

const household = due('household', 'Household', 870)
const internet = due('internet', 'Internet', 120, { billingDate: '2026-07-29' })
const power = due('power', 'Electricity', 95)
const powerBill = billFor(power, { amountMode: 'Average' })

type Props = React.ComponentProps<typeof BillReviewSheet>

function renderSheet(overrides: Partial<Props> = {}) {
  const onSkip = vi.fn<Props['onSkip']>(() => true)
  const props: Props = {
    isOpen: true, pendingNotifications: [household], currency: 'MYR', hideSensitive: false,
    onClose: vi.fn(), onViewBills: vi.fn(), onAddBill: vi.fn(), onConfirm: vi.fn(), onSkip, onUndoSkip: vi.fn(), onRemove: vi.fn(),
    ...overrides,
  }
  const view = render(<BillReviewSheet {...props} />)
  return { ...props, onSkip, update: (next: Partial<Props>) => view.rerender(<BillReviewSheet {...props} {...next} />) }
}

const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const tick = (name: RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }))

describe('BillReviewSheet', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-30T10:00:00+08:00'))
  })
  afterEach(() => { vi.useRealTimers() })

  describe('with one bill', () => {
    it('confirms it in one press, on its due date', () => {
      const { onConfirm } = renderSheet()
      expect(screen.queryByRole('checkbox')).toBeNull()
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledExactlyOnceWith(household, '2026-07-28', undefined, false)
    })

    it('takes no second press while the first is on its way', () => {
      const { onConfirm } = renderSheet()
      fireEvent.click(button('Confirm paid'))
      expect(button('Confirm paid').disabled).toBe(true)
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledOnce()
    })

    it('can be confirmed again after its payment was refused and it came back', () => {
      const { onConfirm, update } = renderSheet()
      fireEvent.click(button('Confirm paid'))
      update({ pendingNotifications: [] })
      update({ pendingNotifications: [household] })
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledTimes(2)
    })

    it('fills a part payment from a quick fraction and clears it once the bill is part paid', () => {
      const { onConfirm, update } = renderSheet()
      fireEvent.click(screen.getByRole('switch', { name: 'Paid only part of Household' }))
      fireEvent.click(button('50%'))
      expect(screen.getByRole('status').textContent).toContain('435.00 stays due')
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledWith(household, '2026-07-28', 435, false)

      update({ pendingNotifications: [{ ...household, amount: 435, paidAmount: 435, status: 'PartiallyPaid' }] })
      expect(screen.queryByLabelText('Amount paid')).toBeNull()
      expect(screen.getByText(/435\.00 paid/)).toBeTruthy()
      expect(button('Skip Household').disabled).toBe(true)
      expect(button('Skip Household').title).toMatch(/already been paid/)
      expect(button('Confirm paid').disabled).toBe(false)
    })

    it('explains a part payment that covers the bill instead of sending it', () => {
      const { onConfirm } = renderSheet()
      fireEvent.click(screen.getByRole('switch', { name: 'Paid only part of Household' }))
      fireEvent.change(screen.getByLabelText('Amount paid'), { target: { value: '870' } })
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).not.toHaveBeenCalled()
      expect(screen.getByRole('status').textContent).toMatch(/Enter less than/)
      expect(button('Skip Household').disabled).toBe(false)
      expect(button('Remove Household').disabled).toBe(false)
    })

    it('returns to paying in full when part payment is turned off', () => {
      const { onConfirm } = renderSheet()
      const part = screen.getByRole('switch', { name: 'Paid only part of Household' })
      fireEvent.click(part)
      fireEvent.change(screen.getByLabelText('Amount paid'), { target: { value: '100' } })
      fireEvent.click(part)
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledWith(household, '2026-07-28', undefined, false)
    })

    it('closes a lower varying bill at its actual amount, even for an automatic deduction', () => {
      const auto = { ...power, paymentMode: 'AutoDeduct' }
      const { onConfirm } = renderSheet({ pendingNotifications: [auto], bills: [{ ...powerBill, recentBills: { '2026-06-28': 100 } }] })
      expect(screen.queryByRole('switch')).toBeNull()
      fireEvent.change(screen.getByLabelText('Actual bill amount'), { target: { value: '80' } })
      expect(screen.getByText(/20\.00 lower/)).toBeTruthy()
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledWith(auto, '2026-07-28', 80, true)
    })

    it('skips or removes it from its own details', () => {
      const { onSkip, onRemove } = renderSheet()
      fireEvent.click(button('Remove Household'))
      expect(onRemove).toHaveBeenCalledExactlyOnceWith('household-bill')
      fireEvent.click(button('Skip Household'))
      fireEvent.click(button('Skip bill'))
      expect(onSkip.mock.calls.map(([skipped]) => skipped)).toEqual([household])
    })

    it('skips nothing on one press, and nothing when the answer is no', () => {
      const { onSkip } = renderSheet()
      fireEvent.click(button('Skip Household'))
      expect(screen.getByText(/^Household due .* will not be recorded as paid/)).toBeTruthy()
      fireEvent.click(button('Cancel'))
      expect(onSkip).not.toHaveBeenCalled()
      expect(button('Confirm paid').disabled).toBe(false)
    })

    it('stays ready to be paid when the skip was refused', () => {
      renderSheet({ onSkip: () => false })
      fireEvent.click(button('Skip Household'))
      fireEvent.click(button('Skip bill'))
      expect(button('Confirm paid').disabled).toBe(false)
    })
  })

  describe('with bills skipped lately', () => {
    const skippedBills = [{ ...internet, status: 'Discarded', transactionId: 'skip-1' }]
    const undoName = /^Undo skip of Internet, /

    it('keeps them folded under the bills still waiting', () => {
      const { onUndoSkip } = renderSheet({ skippedBills })
      const summary = screen.getByText('Skipped in the last 30 days (1)')
      expect(summary.closest('details')?.open).toBe(false)
      fireEvent.click(summary)
      expect(summary.closest('details')?.open).toBe(true)
      fireEvent.click(button(undoName))
      expect(onUndoSkip).toHaveBeenCalledExactlyOnceWith(skippedBills[0])
      expect(document.activeElement?.textContent).toMatch(/Bills to review/)
    })

    it('shows them at once when nothing else is waiting', () => {
      renderSheet({ pendingNotifications: [], skippedBills })
      expect(button(undoName).disabled).toBe(false)
    })

    it('shows no amount and changes nothing while amounts are hidden', () => {
      renderSheet({ pendingNotifications: [], skippedBills, hideSensitive: true })
      expect(button(undoName).disabled).toBe(true)
      expect(screen.getByRole('dialog').textContent).not.toContain('120')
    })
  })

  describe('with a bill paid from the Stability fund', () => {
    const roadTax = due('road-tax', 'Road tax', 300, { ledgerCategory: 'Stability' })

    it('asks whether the money goes back before it records the payment', () => {
      const { onConfirm } = renderSheet({ pendingNotifications: [roadTax] })
      expect(screen.getByRole('heading', { name: /Will you put this back\?/ })).toBeTruthy()
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).not.toHaveBeenCalled()
      expect(screen.getByRole('alert').textContent).toBe('Choose whether you will put this money back.')

      fireEvent.click(screen.getByRole('radio', { name: "I'll put this back" }))
      expect(screen.queryByRole('alert')).toBeNull()
      fireEvent.click(screen.getByRole('radio', { name: '6 cycles' }))
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledExactlyOnceWith(
        roadTax, '2026-07-28', undefined, false, { stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 6 },
      )
    })

    it('records one that is spent for good as such', () => {
      const { onConfirm } = renderSheet({ pendingNotifications: [roadTax] })
      fireEvent.click(screen.getByRole('radio', { name: "This one's spent for good" }))
      fireEvent.click(button('Confirm paid'))
      expect(onConfirm).toHaveBeenCalledExactlyOnceWith(
        roadTax, '2026-07-28', undefined, false, { stabilityReloadIntent: 'NotRequired' },
      )
    })

    it('opens it among others when ticked, and holds the whole batch until it is answered', () => {
      const { onConfirm } = renderSheet({ pendingNotifications: [household, roadTax] })
      tick(/Select Household/)
      tick(/Select Road tax/)
      const row = screen.getByRole('article', { name: 'Road tax' })
      expect(within(row).getByRole('button', { expanded: true })).toBeTruthy()
      expect(within(screen.getByRole('article', { name: 'Household' })).queryByRole('radiogroup')).toBeNull()

      fireEvent.click(button('Confirm 2 paid'))
      expect(onConfirm).not.toHaveBeenCalled()
      fireEvent.click(within(row).getByRole('radio', { name: "This one's spent for good" }))
      fireEvent.click(button('Confirm 2 paid'))
      expect(onConfirm).toHaveBeenCalledTimes(2)
    })

    it('skips it without a question, since nothing leaves the fund', () => {
      const { onSkip } = renderSheet({ pendingNotifications: [roadTax] })
      fireEvent.click(button('Skip Road tax'))
      fireEvent.click(button('Skip bill'))
      expect(onSkip.mock.calls.map(([skipped]) => skipped)).toEqual([roadTax])
    })
  })

  describe('with many bills', () => {
    const many = { pendingNotifications: [internet, household, power], bills: [powerBill] }

    it('confirms only the ticked bills, together', () => {
      const { onConfirm } = renderSheet(many)
      expect(button('Confirm paid').disabled).toBe(true)
      tick(/Select Household/)
      tick(/Select Internet/)
      expect(screen.getByText(/2 selected · .*990\.00/)).toBeTruthy()
      fireEvent.click(button('Confirm 2 paid'))
      expect(vi.mocked(onConfirm).mock.calls).toEqual([
        [internet, '2026-07-29', undefined, false],
        [household, '2026-07-28', undefined, false],
      ])
    })

    it('leaves a varying bill out of select all, and opens it for its amount when ticked', () => {
      const { onConfirm } = renderSheet(many)
      fireEvent.click(screen.getByLabelText('Select all fixed (2)'))
      expect(button('Confirm 2 paid')).toBeTruthy()

      tick(/Select Electricity/)
      const row = screen.getByRole('article', { name: 'Electricity' })
      expect(within(row).getByRole('button', { expanded: true })).toBeTruthy()
      fireEvent.change(within(row).getByLabelText('Actual bill amount'), { target: { value: '101.40' } })
      fireEvent.click(button('Confirm 3 paid'))
      expect(onConfirm).toHaveBeenCalledWith(power, '2026-07-28', 101.4, true)
    })

    it('records every bill as paid today when asked', () => {
      const { onConfirm } = renderSheet(many)
      fireEvent.click(screen.getByRole('switch', { name: /Record as paid today/ }))
      tick(/Select Household/)
      expect(screen.getByText('Recorded as paid today')).toBeTruthy()
      fireEvent.click(button('Confirm 1 paid'))
      expect(onConfirm).toHaveBeenCalledWith(household, '2026-07-30', undefined, false)
    })

    it('opens the bill that still needs an amount and sends nothing', () => {
      const { onConfirm } = renderSheet(many)
      fireEvent.click(screen.getByRole('switch', { name: 'Paid only part of Household', hidden: true }))
      tick(/Select Internet/)
      fireEvent.click(button('Confirm 2 paid'))
      expect(onConfirm).not.toHaveBeenCalled()
      const row = screen.getByRole('article', { name: 'Household' })
      expect(within(row).getByRole('button', { expanded: true })).toBeTruthy()
      expect(within(row).getByText('Enter the amount you paid.').className).toContain('text-destructive')
    })

    it('skips the ticked bills together unless one is already part paid', () => {
      const partPaid = { ...internet, status: 'PartiallyPaid', paidAmount: 20 }
      const { onSkip, update } = renderSheet(many)
      fireEvent.click(screen.getByLabelText('Select all fixed (2)'))
      update({ ...many, pendingNotifications: [partPaid, household, power] })
      expect(button('Skip 2').disabled).toBe(true)

      update(many)
      fireEvent.click(button('Skip 2'))
      // One question covers both.
      fireEvent.click(button('Skip 2 bills'))
      expect(onSkip.mock.calls.map(([skipped]) => skipped)).toEqual(expect.arrayContaining([household, internet]))
      expect(onSkip).toHaveBeenCalledTimes(2)
    })

    it('still asks for a tick once one bill is left, so a repeated press confirms nothing', () => {
      const { onConfirm, update } = renderSheet({ pendingNotifications: [household, internet] })
      tick(/Select Household/)
      fireEvent.click(button('Confirm 1 paid'))
      update({ pendingNotifications: [internet] })
      expect(button('Confirm paid').disabled).toBe(true)
      expect(screen.getByRole('checkbox', { name: /Select Internet/ })).toBeTruthy()
      expect(onConfirm).toHaveBeenCalledOnce()
    })

    it('names the account from the occurrence, then from the bill', () => {
      const accounts = [
        { id: 'main', name: 'Everyday bank', bucket: powerBill.ledgerCategory, isArchived: false },
        { id: 'joint', name: 'Joint', bucket: household.ledgerCategory, isArchived: false },
      ] as LedgerAccount[]
      renderSheet({ pendingNotifications: [{ ...household, accountId: 'joint' }, power], bills: [powerBill], accounts })
      expect(screen.getByText(/· Joint/)).toBeTruthy()
      expect(screen.getByText(/· Everyday bank/)).toBeTruthy()
    })

    it('names the bill’s own account once the one it came due with is closed', () => {
      const accounts = [
        { id: 'main', name: 'Everyday bank', bucket: power.ledgerCategory, isArchived: false },
        { id: 'old', name: 'Old bank', bucket: power.ledgerCategory, isArchived: true },
      ] as LedgerAccount[]
      renderSheet({ pendingNotifications: [{ ...power, accountId: 'old' }, household], bills: [powerBill], accounts })
      expect(screen.queryByText(/Old bank/)).toBeNull()
      expect(screen.getByText(/· Everyday bank/)).toBeTruthy()
    })
  })

  it('locks every action and hides every figure while balances are hidden', () => {
    const onRevealSensitive = vi.fn()
    renderSheet({ pendingNotifications: [household, power], bills: [powerBill], hideSensitive: true, onRevealSensitive })
    expect(screen.getByRole('dialog').textContent).not.toMatch(/870|95\.00|965/)
    expect(button('Confirm paid').disabled).toBe(true)
    expect(screen.getAllByRole('checkbox').every(box => (box as HTMLInputElement).disabled)).toBe(true)
    fireEvent.click(button('Unhide'))
    expect(onRevealSensitive).toHaveBeenCalledOnce()
  })

  describe('with nothing waiting', () => {
    it('shows what is due next and leads to the bills', () => {
      const { onViewBills } = renderSheet({
        pendingNotifications: [], bills: [billFor(household, { nextDueDate: '2026-08-02' }), powerBill],
      })
      expect(screen.getByText('All caught up')).toBeTruthy()
      expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
        expect.stringMatching(/Household.*Due in 3 days.*870\.00/),
        expect.stringMatching(/Electricity.*Due in 29 days.*95\.00.*Estimate/),
      ])
      fireEvent.click(button('View all bills'))
      expect(onViewBills).toHaveBeenCalledOnce()
    })

    it('masks upcoming amounts while balances are hidden', () => {
      renderSheet({ pendingNotifications: [], bills: [powerBill], hideSensitive: true })
      expect(screen.getByRole('listitem').textContent).not.toMatch(/95/)
    })

    it('offers to add the first bill', () => {
      const { onAddBill } = renderSheet({ pendingNotifications: [], bills: [] })
      fireEvent.click(button('Add a bill'))
      expect(onAddBill).toHaveBeenCalledOnce()
    })
  })
})
