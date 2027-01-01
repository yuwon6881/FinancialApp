import { describe, expect, it, vi } from 'vitest'
import type { LedgerAccount, PendingNotification, RecurringPayment } from '../../types'
import type { QueuedOp } from '../../lib/outbox'
import { createRecurringActions } from './recurringActions'

/**
 * A bill authored before account attribution carries an empty account id rather than a null one.
 * Forwarding that empty string asked the server to settle into an account named "", which came
 * back as "account not assigned" — and nothing the account review could offer would satisfy it.
 * Queued as a missing account instead, the outbox's placement pass fills it in or asks.
 */
describe('recurring settlement account attribution', () => {
  const legacyBill: RecurringPayment = {
    id: 'bill-1',
    name: 'Internet',
    amount: 100,
    category: 'Bills',
    ledgerCategory: 'Essentials',
    frequency: 'Monthly',
    startDate: '2026-01-01',
    dueDate: 1,
    paymentMode: 'Manual',
    active: true,
    nextDueDate: '2026-09-01',
    accountId: '',
  }

  const notification: PendingNotification = {
    id: 'noti-1',
    recurringPaymentId: 'bill-1',
    name: 'Internet',
    amount: 100,
    billingDate: '2026-09-01',
    category: 'Bills',
    ledgerCategory: 'Essentials',
  } as PendingNotification

  it('closes a cheaper variable bill without leaving a false remainder', () => {
    const { actions, queued } = createHarness([{ ...legacyBill, amountMode: 'Average' }])
    actions.handleConfirmSubscription(notification, '2026-09-01', 65, true)
    expect(queued[0].payload).toMatchObject({ confirmVariable: true, amount: 65,
      optimisticNextOccurrenceDate: '2026-10-01', optimisticTransaction: { amount: -65 } })
  })

  it('puts the put-back answer on the ledger row of a bill paid from the fund', () => {
    const reload = { stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 6 } as const
    const { actions, queued } = createHarness([{ ...legacyBill, ledgerCategory: 'Stability' }])
    actions.handleConfirmSubscription({ ...notification, ledgerCategory: 'Stability' }, '2026-09-01', undefined, false, reload)
    actions.handlePayEarly('bill-1', undefined, 'fund', true, undefined, { stabilityReloadIntent: 'NotRequired' })
    expect(queued.map(op => op.payload?.optimisticTransaction)).toEqual([
      expect.objectContaining({ amount: -100, ...reload }),
      expect.objectContaining({ amount: -100, stabilityReloadIntent: 'NotRequired' }),
    ])
  })

  function createHarness(payments: RecurringPayment[], accounts: Array<Partial<LedgerAccount>> = []) {
    const queued: QueuedOp[] = []
    const showToast = vi.fn()
    const actions = createRecurringActions({
      allRecurringPayments: payments,
      accounts,
      guardSensitive: () => true,
      toOutboxPayload: (value: object) => value as never,
      mutateQueue: (reducer: (queue: QueuedOp[]) => QueuedOp[]) => { queued.push(...reducer([])) },
      snapshotForUndo: vi.fn(),
      setConfirmModalData: vi.fn(),
      showToast,
    } as unknown as Parameters<typeof createRecurringActions>[0])
    return { actions, queued, showToast }
  }

  it('queues a bill with no account as needing one rather than as an empty account', () => {
    const { actions, queued } = createHarness([legacyBill])

    actions.handleConfirmSubscription(notification, '2026-09-01')

    const payload = queued[0].payload as Record<string, unknown>
    expect(payload.accountId).toBeUndefined()
    expect((payload.optimisticTransaction as Record<string, unknown>).accountId).toBeUndefined()
  })

  it('keeps paying early from a bill with no account out of the empty-account trap', () => {
    const { actions, queued } = createHarness([legacyBill])

    actions.handlePayEarly('bill-1')

    const payload = queued[0].payload as Record<string, unknown>
    expect(payload.accountId).toBeUndefined()
  })

  it('still settles into the occurrence’s own frozen account when it has one', () => {
    const { actions, queued } = createHarness([{ ...legacyBill, accountId: 'acc-new' }])

    actions.handleConfirmSubscription({ ...notification, accountId: 'acc-frozen' }, '2026-09-01')

    expect((queued[0].payload as Record<string, unknown>).accountId).toBe('acc-frozen')
  })

  it('falls back to the bill’s account for an occurrence with no snapshot', () => {
    const { actions, queued } = createHarness([{ ...legacyBill, accountId: 'acc-main' }])

    actions.handleConfirmSubscription(notification, '2026-09-01')

    expect((queued[0].payload as Record<string, unknown>).accountId).toBe('acc-main')
  })

  it('omits optimisticNextOccurrenceDate on partial payment and sets it on full payment', () => {
    const { actions, queued } = createHarness([legacyBill])

    actions.handleConfirmSubscription(notification, '2026-09-01', 40)
    expect((queued[0].payload as Record<string, unknown>).optimisticNextOccurrenceDate).toBeUndefined()
    expect((queued[0].payload as Record<string, unknown>).amount).toBe(40)

    actions.handleConfirmSubscription(notification, '2026-09-01')
    expect((queued[1].payload as Record<string, unknown>).optimisticNextOccurrenceDate).toBeDefined()
    expect((queued[1].payload as Record<string, unknown>).amount).toBeUndefined()
  })

  it('shows no further due date once the last bill is paid or skipped', () => {
    const { actions, queued } = createHarness([{ ...legacyBill, endDate: '2026-09-20' }])
    actions.handleConfirmSubscription(notification, '2026-09-01')
    actions.handleDiscardSubscription(notification)
    actions.handlePayEarly('bill-1')
    expect(queued.map(op => op.payload?.optimisticNextOccurrenceDate)).toEqual([null, null, null])
  })

  it('undoes a skip by taking away the ledger row it left', () => {
    const { actions, queued } = createHarness([legacyBill])
    const skipped = { ...notification, status: 'Discarded', transactionId: 'skip-1' }
    actions.handleUndoSkip(skipped)
    expect(queued[0]).toMatchObject({
      entity: 'transaction', type: 'delete', targetId: 'skip-1', isUndo: true,
      payload: {
        name: 'Internet',
        undoSnapshot: { id: 'skip-1', amount: 0, ledgerCategory: 'Discarded', recurringPaymentId: 'bill-1', recurringOccurrenceDate: '2026-09-01' },
      },
    })
  })

  describe('when the account a bill came due with is closed', () => {
    const closed = { id: 'old', bucket: 'Essentials', isArchived: true } as const
    const open = { id: 'new', bucket: 'Essentials', isArchived: false } as const

    it('pays it from the account the bill uses now', () => {
      const { actions, queued } = createHarness([{ ...legacyBill, accountId: 'new' }], [closed, open])
      actions.handleConfirmSubscription({ ...notification, accountId: 'old' }, '2026-09-01')
      expect(queued[0].payload).toMatchObject({ accountId: 'new', optimisticTransaction: { accountId: 'new' } })
    })

    it('leaves the account out when none it could use is open, so the user is asked', () => {
      const { actions, queued } = createHarness([{ ...legacyBill, accountId: 'old' }], [closed, open])
      actions.handleConfirmSubscription({ ...notification, accountId: 'old' }, '2026-09-01')
      expect(queued[0].payload?.accountId).toBeUndefined()
    })

    it('does not resume the bill, and says what to do instead', () => {
      const paused = { ...legacyBill, active: false, accountId: 'old', name: 'Internet' }
      const { actions, queued, showToast } = createHarness([paused], [closed, open])
      actions.handleToggleActive('bill-1')
      expect(queued).toEqual([])
      expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Edit the bill to choose an open one'), 'Bill still paused', 'warning')

      const other = createHarness([{ ...paused, accountId: 'new' }], [closed, open])
      other.actions.handleToggleActive('bill-1')
      expect(other.queued[0]).toMatchObject({ type: 'toggle', payload: { active: true } })
    })
  })

  it('finishes a part paid bill where it was started, after the bill moved to another bucket', () => {
    const moved = { ...legacyBill, ledgerCategory: 'Rewards', accountId: 'fun', nextAccountId: 'daily', nextPaidAmount: 40 }
    const { actions, queued } = createHarness([moved], [
      { id: 'daily', bucket: 'Essentials', isArchived: false }, { id: 'fun', bucket: 'Rewards', isArchived: false },
    ])
    actions.handlePayEarly('bill-1', 60, 'daily', true)
    expect(queued[0].payload).toMatchObject({ accountId: 'daily', optimisticTransaction: { accountId: 'daily', ledgerCategory: 'Essentials', amount: -60 } })
  })

  it('saves an edit without the marks of a waiting row, and says when the end date was cleared', () => {
    const { actions, queued } = createHarness([{ ...legacyBill, endDate: '2027-01-01' }])
    actions.handleUpdatePayment('bill-1', { ...legacyBill, name: '  Fibre ', isPendingSync: true, pendingSyncOperationId: 'op-1' })
    expect(queued[0].payload).toMatchObject({ name: 'Fibre', endDate: null, undoSnapshot: { endDate: '2027-01-01' } })
    expect(queued[0].payload).not.toHaveProperty('isPendingSync')
    expect(queued[0].payload).not.toHaveProperty('pendingSyncOperationId')
  })
})
