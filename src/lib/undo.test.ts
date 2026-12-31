import { describe, expect, it, vi } from 'vitest'
import type { DispatchResult, QueuedOp } from './outbox'
import { enqueue } from './outboxEnqueue'
import { sanitizeQueuedOps } from './outboxSanitize'
import { getSyncSuccessToast } from './outboxToasts'
import { buildUndoAction, releaseUndoSnapshot, remapUndoSnapshotTarget, snapshotForUndo, type UndoSnapshot } from './undo'

const op = (entity: QueuedOp['entity'], type: QueuedOp['type'], targetId = '1', payload?: QueuedOp['payload']): QueuedOp => ({
  id: 'op-1', entity, type, targetId, payload, createdAt: Date.parse('2026-12-27T17:00:00.000Z'), retryCount: 0,
})

/** The day of that change in Malaysia, an hour past midnight there. */
const madeOn = '2026-12-28'

describe('undoing a change to a bill', () => {
  const bill = {
    id: 'rec-1', name: 'Rent', amount: -1200, frequency: 'Monthly', category: 'Home', ledgerCategory: 'Essentials',
    accountId: 'main', dueDate: 1, startDate: '2026-01-01', nextDueDate: '2027-02-01', active: true, paymentMode: 'Manual',
    reminderEnabled: true, reminderMode: 'Daily', reminderLeadDays: 7,
  } as const
  const undo = (type: QueuedOp['type'], payload: QueuedOp['payload'], result?: DispatchResult) => {
    const enqueue = vi.fn()
    buildUndoAction(new Map(), op('recurringPayment', type, 'rec-1', payload), result, enqueue)?.onAction()
    return enqueue.mock.calls[0]
  }

  it('puts a deleted bill back as the server held it, with its reminder and next due date', () => {
    const deleted = { ...bill, amount: -1300, nextDueDate: null } as unknown as DispatchResult
    expect(undo('delete', { undoSnapshot: bill }, deleted)).toEqual(['recurringPayment', 'add', 'rec-1', {
      ...bill, amount: -1300, nextDueDate: '2027-02-01', madeOn,
    }])
    expect(undo('delete', { undoSnapshot: bill })).toEqual(['recurringPayment', 'add', 'rec-1', { ...bill, madeOn }])
  })

  it('says what the edit made of the bill, so only that is taken back', () => {
    expect(undo('update', { ...bill, name: 'Flat', undoSnapshot: bill })).toEqual(['recurringPayment', 'update', 'rec-1', {
      ...bill, undoSnapshot: { ...bill, name: 'Flat' }, madeOn,
    }])
  })

  it('counts from the day of the change it takes back, so a bill due since then is due again', () => {
    expect(undo('toggle', { active: false, name: 'Rent', undoSnapshot: bill })?.[3]).toMatchObject({ active: true, madeOn })
    expect(undo('delete', { undoSnapshot: bill, madeOn: '2026-12-20' })?.[3]).toMatchObject({ madeOn: '2026-12-20' })
  })

  it('puts back the usual reminder on a bill that never had one', () => {
    const { reminderEnabled: _on, reminderMode: _mode, reminderLeadDays: _days, ...plain } = bill
    expect(undo('reminder', { reminderEnabled: true, undoSnapshot: plain })?.[3]).toMatchObject({
      reminderEnabled: false, reminderMode: 'Once', reminderLeadDays: 1,
    })
  })
})

describe('undoing a delete that took the place of an edit never sent', () => {
  // Through the real queue, as the app does it: change it, delete it, send the delete, press Undo.
  const bringBack = (entity: QueuedOp['entity'], row: { id: string | number }, change: object, answer: object, type: 'update' | 'toggle' = 'update') => {
    const id = String(row.id)
    const edited = type === 'update' ? { ...row, ...change } : change
    let queue = enqueue([], entity, type, id, { ...edited, undoSnapshot: row })
    queue = enqueue(queue, entity, 'delete', id, { undoSnapshot: { ...row, ...change } })
    expect(queue.map(item => item.type)).toEqual(['delete'])
    // Whatever waits in the queue has to survive the app being closed.
    const [kept] = sanitizeQueuedOps(JSON.parse(JSON.stringify(queue)))
    const put = vi.fn()
    buildUndoAction(new Map(), kept, answer as DispatchResult, put)?.onAction()
    return put.mock.calls[0]?.[3]
  }
  const entry = {
    id: 'tx-1', date: '2026-12-30', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -12, accountId: 'main',
  }

  it('brings an entry back as it was on screen, with what another device changed', () => {
    expect(bringBack('transaction', entry, { amount: -21 }, { ...entry, description: 'Lunch with Mei' }))
      .toMatchObject({ amount: -21, description: 'Lunch with Mei', accountId: 'main' })
    expect(bringBack('transaction', entry, { ledgerCategory: 'Rewards', accountId: 'fun' }, entry))
      .toMatchObject({ ledgerCategory: 'Rewards', accountId: 'fun', amount: -12 })
  })

  it('brings a bill back paused when it was paused before it was deleted', () => {
    const bill = { id: 'rec-1', name: 'Gym', amount: -90, frequency: 'Monthly', startDate: '2026-01-05', dueDate: 5, active: true, nextDueDate: '2027-01-05' }
    expect(bringBack('recurringPayment', bill, { active: false, name: 'Gym', nextDueDate: null }, bill, 'toggle')).toMatchObject({ active: false })
  })

  it('brings back a deleted bill without the month it was already paid for', () => {
    vi.setSystemTime('2026-08-12T04:00:00Z')
    const put = vi.fn()
    // Paid on the 5th, then moved to the 20th. The server's answer no longer says when it is due next.
    const deleted = { id: 'rec-1', name: 'Gym', amount: -90, frequency: 'Monthly', startDate: '2026-08-20', dueDate: 20,
      active: true, nextDueDate: null, trackedFrom: '2026-09-01', accountId: 'main', paymentMode: 'Manual', category: 'Bills', ledgerCategory: 'Essentials' }
    buildUndoAction(new Map(), op('recurringPayment', 'delete', 'rec-1'), deleted as unknown as DispatchResult, put)?.onAction()
    vi.useRealTimers()
    expect(put).toHaveBeenCalledWith('recurringPayment', 'add', 'rec-1', expect.objectContaining({ nextDueDate: '2026-09-20', trackedFrom: '2026-09-01' }))
  })

  it('never brings a commitment back holding more than its lowered target', () => {
    const goal = { id: 5, name: 'Laptop', targetAmount: 900, earmarkedAmount: 200, targetDate: '2027-01-01', isRecurring: false }
    expect(bringBack('savingsGoal', goal, { targetAmount: 150 }, { ...goal })).toMatchObject({ targetAmount: 150, earmarkedAmount: 150 })
  })

  it('brings a cash movement and a trade back with their corrected figures', () => {
    const flow = { id: 'cf-1', accountId: 'broker', type: 'Withdrawal', currency: 'MYR', amount: -50, date: '2026-12-01', toCurrency: null, toAmount: null }
    expect(bringBack('investmentCashFlow', flow, { amount: 80 }, flow)).toMatchObject({ amount: -80, type: 'Withdrawal' })
    expect(bringBack('investmentCashFlow', flow, { type: 'Deposit', amount: 50 }, flow)).toMatchObject({ amount: 50, type: 'Deposit' })
    const trade = { id: 'tr-1', type: 'Buy', units: 10, unitPrice: 2 }
    expect(bringBack('investmentActivity', trade, { unitPrice: 2.5 }, { transactions: [trade, { id: 'tr-2', type: 'Sell', units: 1, unitPrice: 3 }] }))
      .toMatchObject({ transactions: [{ id: 'tr-1', units: 10, unitPrice: 2.5 }, { id: 'tr-2', unitPrice: 3 }] })
  })
})

describe('undoing a change to a loan, a commitment or a reward', () => {
  const undo = (entity: QueuedOp['entity'], type: QueuedOp['type'], payload: QueuedOp['payload'], result?: DispatchResult) => {
    const enqueue = vi.fn()
    buildUndoAction(new Map(), op(entity, type, '5', payload), result, enqueue)?.onAction()
    return enqueue.mock.calls[0]
  }
  const loan = { id: '5', name: 'Car loan', recurringPaymentId: 'bill-a', openingPrincipal: 1000, termPeriods: 12 }
  const goal = { id: 5, name: 'Laptop', targetAmount: 900, earmarkedAmount: 200, targetDate: '2027-01-01', isRecurring: false }
  const reward = { id: 5, name: 'Camera', price: 250, priority: 'Medium', isPurchased: false, isActive: false, createdAt: '2026-01-01T00:00:00.000Z' }

  it.each([
    ['loan', loan, { name: 'Car' }],
    ['savingsGoal', goal, { name: 'Notebook' }],
    ['wishlistItem', reward, { name: 'Lens' }],
  ] as const)('says what the edit made of a %s, so only that is taken back', (entity, before, change) => {
    expect(undo(entity, 'update', { ...before, ...change, undoSnapshot: before })?.[3])
      .toEqual({ ...before, undoSnapshot: { ...before, ...change } })
  })

  it('restores a deleted one as the server held it, not as this device last saw it', () => {
    expect(undo('loan', 'delete', { undoSnapshot: loan }, { ...loan, termPeriods: 24 } as unknown as DispatchResult))
      .toEqual(['loan', 'add', '5', { ...loan, termPeriods: 24 }])
    expect(undo('savingsGoal', 'delete', { undoSnapshot: goal }, { ...goal, earmarkedAmount: 350 } as unknown as DispatchResult)?.[3])
      .toMatchObject({ earmarkedAmount: 350 })
    expect(undo('wishlistItem', 'delete', { undoSnapshot: reward }, { ...reward, price: 199 } as unknown as DispatchResult)?.[3])
      .toMatchObject({ price: 199, createdAt: reward.createdAt })
    expect(undo('loan', 'delete', { undoSnapshot: loan })).toEqual(['loan', 'add', '5', loan])
  })

  it('takes the end a loan gave an open-ended bill off that bill again', () => {
    expect(undo('loan', 'add', { ...loan, billHadNoEnd: true })?.[3]).toMatchObject({ reopenBill: true })
    expect(undo('loan', 'add', { ...loan, billHadNoEnd: false })?.[3]).not.toHaveProperty('reopenBill')
    expect(undo('loan', 'update', { ...loan, recurringPaymentId: 'bill-b', billHadNoEnd: true, undoSnapshot: loan })?.[3])
      .toMatchObject({ recurringPaymentId: 'bill-a', reopenBill: true })
    expect(undo('loan', 'update', { ...loan, name: 'Car', undoSnapshot: loan })?.[3]).not.toHaveProperty('reopenBill')
  })

  it('hands the focus back to the reward it was taken from', () => {
    expect(undo('wishlistItem', 'update', { ...reward, isActive: true, focusTakenFrom: 9, undoSnapshot: reward })?.[3])
      .toMatchObject({ isActive: false, focusReturnsTo: 9 })
  })
})

describe('undoing a change to an account, a category or the budget settings', () => {
  const undo = (entity: QueuedOp['entity'], type: QueuedOp['type'], targetId: string, payload: object, result?: unknown) => {
    const enqueue = vi.fn()
    buildUndoAction(new Map(), op(entity, type, targetId, payload as QueuedOp['payload']), result as DispatchResult, enqueue)?.onAction()
    return enqueue.mock.calls[0]
  }
  const card = { id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', isArchived: true, remaining: 0, creditLimit: 5000, statementDay: 12 }

  it('brings a deleted account back as the server held it', () => {
    expect(undo('ledgerAccount', 'delete', 'visa', { undoSnapshot: card }, { ...card, name: 'Visa Gold' }))
      .toEqual(['ledgerAccount', 'add', 'visa', { ...card, name: 'Visa Gold' }])
    expect(undo('ledgerAccount', 'delete', 'visa', { undoSnapshot: card })).toEqual(['ledgerAccount', 'add', 'visa', card])
  })

  it('says what the edit made of an account, so only that is taken back', () => {
    expect(undo('ledgerAccount', 'update', 'visa', { name: 'Visa', creditLimit: 8000, undoSnapshot: card })?.[3])
      .toEqual({ ...card, undoSnapshot: { ...card, creditLimit: 8000 } })
  })

  it('puts back only the limit or the kind of money that was changed on a category', () => {
    const food = { id: 'cat-1', name: 'Food', type: 'both', cycleLimit: 400 }
    const undone = (change: object) => {
      const { undoSnapshot: _seen, ...payload } = undo('category', 'update', 'cat-1', { name: 'Food', ...change, undoSnapshot: food })![3]
      return payload
    }
    expect(undone({ cycleLimit: 500 })).toEqual({ name: 'Food', cycleLimit: 400 })
    expect(undone({ type: 'outflow' })).toEqual({ name: 'Food', type: 'both' })
    // Money in only takes the limit away with it.
    expect(undone({ type: 'inflow', cycleLimit: null })).toEqual({ name: 'Food', type: 'both', cycleLimit: 400 })
  })

  it('says what a budget save made of the settings, so a currency switched since stays', () => {
    const before = { cycleDay: 28, currency: 'MYR', essentialsAlloc: 0.5 }
    expect(undo('settings', 'update', 'settings', { cycleDay: 1, currency: 'MYR', essentialsAlloc: 0.5, undoSnapshot: before })?.[3])
      .toEqual({ ...before, undoSnapshot: { ...before, cycleDay: 1 } })
    expect(undo('settings', 'update', 'darkMode', { darkMode: true, undoSnapshot: { darkMode: false } })?.[3]).toEqual({ darkMode: false })
  })
})

describe('undo helpers', () => {
  it('undoes only what a document edit changed, so a link made since then survives', () => {
    const enqueue = vi.fn()
    const before = {
      id: 7, originalFileName: 'tax.pdf', taxYear: 2026, transactionId: null, reliefCategory: 'medical',
      amount: 40, amountCurrency: 'MYR', amountStatus: 'NeedsReview',
    }
    buildUndoAction(new Map(), op('vaultDocument', 'update', '7', { reliefCategory: 'dental', undoSnapshot: before }), undefined, enqueue)?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('vaultDocument', 'update', '7', { name: 'tax.pdf', reliefCategory: 'medical' })

    buildUndoAction(new Map(), op('vaultDocument', 'update', '7', { amount: 45, amountCurrency: 'MYR', amountStatus: 'Confirmed', undoSnapshot: before }), undefined, enqueue)?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('vaultDocument', 'update', '7', {
      name: 'tax.pdf', amount: 40, amountCurrency: 'MYR', amountStatus: 'NeedsReview',
    })
  })

  it('undoes adding, changing and removing a shared cap in the tax year it was done in', () => {
    const enqueue = vi.fn()
    const before = { id: 'cap-1', name: 'Medical', limit: 500, categoryIds: ['a', 'b'] }
    const undo = (type: QueuedOp['type'], payload: QueuedOp['payload']) =>
      buildUndoAction(new Map(), op('taxReliefSharedCap', type, 'cap-1', { taxYear: 2025, ...payload }), undefined, enqueue)?.onAction()

    undo('add', { name: 'Medical' })
    expect(enqueue).toHaveBeenLastCalledWith('taxReliefSharedCap', 'delete', 'cap-1', { taxYear: 2025, name: 'Medical' })
    undo('update', { limit: 900, undoSnapshot: before })
    expect(enqueue).toHaveBeenLastCalledWith('taxReliefSharedCap', 'update', 'cap-1', {
      ...before, taxYear: 2025, undoSnapshot: { ...before, taxYear: 2025, limit: 900 },
    })
    undo('delete', { undoSnapshot: before })
    expect(enqueue).toHaveBeenLastCalledWith('taxReliefSharedCap', 'add', 'cap-1', { ...before, taxYear: 2025 })
  })

  it('undoes both rows of a grouped card settlement together', () => {
    const enqueue = vi.fn()
    const transactions = [
      { id: 'payment', amount: 250 }, { id: 'rebate', amount: 30 },
    ]
    const action = buildUndoAction(new Map(), op('transaction', 'bulkAdd', 'payment', { transactions }), undefined, enqueue)
    expect(action).toBeDefined()
    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('transaction', 'bulkDelete', 'payment', { transactionIds: ['payment', 'rebate'], transactions })
  })
  it('captures the first clean snapshot only', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    snapshotForUndo(snapshots, 'transaction', '1', {
      id: '1', date: '2026-01-01', description: 'Before', category: 'Food',
      ledgerCategory: 'Essentials', amount: -10, isPendingSync: true,
    })
    snapshotForUndo(snapshots, 'transaction', '1', {
      id: '1', date: '2026-01-01', description: 'After', category: 'Food',
      ledgerCategory: 'Essentials', amount: -20,
    })

    expect(snapshots.get('transaction:1')).toMatchObject({ description: 'Before' })
    expect(snapshots.get('transaction:1')).not.toHaveProperty('isPendingSync')
  })

  it('restores a deleted transaction and consumes its snapshot', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    snapshotForUndo(snapshots, 'transaction', '1', {
      id: '1', date: '2026-01-01', description: 'Lunch', category: 'Food',
      ledgerCategory: 'Essentials', amount: -10,
    })
    const enqueue = vi.fn()
    const action = buildUndoAction(snapshots, op('transaction', 'delete'), undefined, enqueue)

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('transaction', 'add', '1', expect.objectContaining({ description: 'Lunch' }))
    expect(snapshots.size).toBe(0)
  })

  it('uses the server id when undoing a wishlist add', () => {
    const enqueue = vi.fn()
    const action = buildUndoAction(new Map(), op('wishlistItem', 'add', '-1'), { id: 42 } as never, enqueue)
    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('wishlistItem', 'delete', '42', undefined)
  })

  it('restores an unclaimed reward with the authoritative deleted transaction identity', () => {
    const enqueue = vi.fn()
    const undoTransaction = {
      id: 'reward-claim-1',
      date: '2026-08-24',
      postedAt: '2026-08-24T03:04:05.000Z',
      description: 'Purchased: Headphones (Wish List)',
      category: 'Other',
      ledgerCategory: 'Rewards',
      amount: -200,
      wishlistItemId: 7,
      accountId: 'rewards-wallet',
    }
    const result = {
      id: 7,
      name: 'Headphones',
      price: 200,
      isPurchased: false,
      undoTransaction,
    }

    buildUndoAction(
      new Map(),
      op('wishlistItem', 'unpurchase', '7', { name: 'stale', price: 1 }),
      result as never,
      enqueue,
    )?.onAction()

    expect(enqueue).toHaveBeenCalledWith('wishlistItem', 'purchase', '7', {
      name: 'Headphones',
      price: 200,
      date: '2026-08-24',
      postedAt: '2026-08-24T03:04:05.000Z',
      purchaseTransactionId: 'reward-claim-1',
      accountId: 'rewards-wallet',
    })
  })

  it('does not offer category-delete undo when replacement migration was requested', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    snapshotForUndo(snapshots, 'category', '1', { id: '1', name: 'Food' })
    expect(buildUndoAction(snapshots, op('category', 'delete', '1', { replacementCategoryId: '2' }), undefined, vi.fn()))
      .toBeUndefined()
  })

  it('uses the authoritative server snapshot when undoing investment activity deletion', () => {
    const enqueue = vi.fn()
    const persisted = { transactions: [{ id: 'buy', type: 'Buy' }] }
    const serverSnapshot = {
      transactions: [
        { id: 'buy', type: 'Buy' },
      ],
    }
    const action = buildUndoAction(
      new Map(),
      op('investmentActivity', 'delete', 'buy', { undoSnapshot: persisted }),
      serverSnapshot as never,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith(
      'investmentActivity',
      'restore',
      'buy',
      serverSnapshot,
    )
  })

  it('uses the normalized server record when undoing cash-flow deletion', () => {
    const enqueue = vi.fn()
    const serverSnapshot = {
      id: 'flow-1',
      accountId: 'account-1',
      currency: 'USD',
      type: 'Withdrawal',
      amount: -25,
      date: '2026-07-24',
    }
    const action = buildUndoAction(
      new Map(),
      op('investmentCashFlow', 'delete', 'flow-1', {
        undoSnapshot: { ...serverSnapshot, amount: 25 },
      }),
      serverSnapshot as never,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith(
      'investmentCashFlow',
      'restore',
      'flow-1',
      serverSnapshot,
    )
  })

  it('undoes investment plan updates from the persisted pre-change values', () => {
    const enqueue = vi.fn()
    const previous = {
      usEquityTarget: 60,
      internationalExUsTarget: 20,
      bondsTarget: 20,
      watchDrift: 5,
      alertDrift: 10,
    }
    const action = buildUndoAction(
      new Map(),
      op('investmentPlan', 'update', 'three-fund', { undoSnapshot: previous }),
      undefined,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', previous)
  })

  it('undoes a persisted settings preference change', () => {
    const enqueue = vi.fn()
    const action = buildUndoAction(
      new Map(),
      op('settings', 'update', 'darkMode', {
        darkMode: true,
        undoSnapshot: { darkMode: false },
      }),
      undefined,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('settings', 'update', 'darkMode', { darkMode: false })
  })

  it('restores a deleted savings goal from its persisted outbox snapshot', () => {
    const enqueue = vi.fn()
    const deletedGoal = {
      id: 7,
      name: 'Car service',
      targetAmount: 1200,
      earmarkedAmount: 300,
      targetDate: '2026-12-20',
      priority: 'Medium',
      status: 'active',
      isRecurring: false,
      recurrenceMonths: 12,
      cycleFundedAmount: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const action = buildUndoAction(
      new Map(),
      op('savingsGoal', 'delete', '7', { undoSnapshot: deletedGoal }),
      undefined,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith(
      'savingsGoal',
      'restore',
      expect.any(String),
      expect.objectContaining({ name: 'Car service', earmarkedAmount: 300 }),
    )
  })

  it.each([
    { held: 600, says: true },
    { held: 800, says: false },
  ])('says released money stays free when undoing a target edit that left $held set aside', ({ held, says }) => {
    const enqueue = vi.fn()
    const before = { id: 7, name: 'Car service', targetAmount: 1000, earmarkedAmount: 800 }
    buildUndoAction(
      new Map(),
      op('savingsGoal', 'update', '7', { undoSnapshot: before }),
      { ...before, targetAmount: Math.min(1000, held), earmarkedAmount: held } as unknown as DispatchResult,
      enqueue,
    )?.onAction()

    const payload = enqueue.mock.calls[0]?.[3]
    expect(payload).toMatchObject({ targetAmount: 1000, earmarkedAmount: held })
    const toast = getSyncSuccessToast({ ...op('savingsGoal', 'update', '7', payload), isUndo: true })
    expect(toast?.message).toBe(says
      ? 'The change to "Car service" was undone. Money it released stays free to spend.'
      : 'The change to "Car service" was undone.')
  })

  it('opens the sensitive reveal prompt when undoing sensitive mode', () => {
    const enqueue = vi.fn()
    const requestSensitiveReveal = vi.fn()
    const action = buildUndoAction(
      new Map(),
      op('settings', 'update', 'hideSensitive', {
        hideSensitive: true,
        undoSnapshot: { hideSensitive: false },
      }),
      undefined,
      enqueue,
      requestSensitiveReveal,
    )

    action?.onAction()
    expect(requestSensitiveReveal).toHaveBeenCalledOnce()
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('re-enables sensitive mode directly when undoing a manual reveal', () => {
    const enqueue = vi.fn()
    const requestSensitiveReveal = vi.fn()
    const action = buildUndoAction(
      new Map(),
      op('settings', 'update', 'hideSensitive', {
        hideSensitive: false,
        undoSnapshot: { hideSensitive: true },
      }),
      undefined,
      enqueue,
      requestSensitiveReveal,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('settings', 'update', 'hideSensitive', { hideSensitive: true })
    expect(requestSensitiveReveal).not.toHaveBeenCalled()
  })

  it('undoes a queued reminder update from the original reminder snapshot', () => {
    const enqueue = vi.fn()
    const previous = {
      id: 'rp-1', name: 'Streaming', amount: 50, frequency: 'Monthly' as const,
      category: 'Bills', ledgerCategory: 'Needs', nextDueDate: '2026-08-01', dueDate: 1,
      startDate: '2026-01-01', active: true, reminderEnabled: false,
      reminderMode: 'Once' as const, reminderLeadDays: 3,
    }
    const action = buildUndoAction(
      new Map(),
      op('recurringPayment', 'reminder', 'rp-1', {
        name: previous.name,
        reminderEnabled: true,
        reminderMode: 'Daily',
        reminderLeadDays: 7,
        undoSnapshot: previous,
      }),
      undefined,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('recurringPayment', 'reminder', 'rp-1', expect.objectContaining({
      reminderEnabled: false,
      reminderMode: 'Once',
      reminderLeadDays: 3,
    }))
  })

  it('queues server-provided category cleanup undo actions', () => {
    const enqueue = vi.fn()
    const action = buildUndoAction(
      new Map(),
      op('category', 'cleanup', 'cleanup-1', { description: 'Old → New' }),
      { appliedCount: 1, undoActions: [{ type: 'deleteByName', categories: ['New'] }] } as never,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('category', 'cleanup', 'cleanup-1:undo', expect.objectContaining({
      actions: [{ type: 'deleteByName', categories: ['New'] }],
      description: 'Old → New',
    }))
  })

  // Loans queued both snapshot tiers long before buildUndoAction had a case for them, so every
  // loan mutation toasted without an Undo button. These pin the three cases down.
  it('offers Undo for a loan add by deleting the row it created', () => {
    const enqueue = vi.fn()
    const action = buildUndoAction(new Map(), op('loan', 'add', 'loan-1', { name: 'Car loan' }), undefined, enqueue)

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('loan', 'delete', 'loan-1', expect.objectContaining({ name: 'Car loan' }))
  })

  it('restores the previous terms when undoing a loan update', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    snapshotForUndo(snapshots, 'loan', 'loan-1', {
      id: 'loan-1', name: 'Car loan', recurringPaymentId: 'rp-1', openingPrincipal: 30000,
      trackingStartDate: '2026-01-01', annualRatePercent: 4.5, termPeriods: 60,
      interestMethod: 'ReducingBalance', snapshot: { outstandingBalance: 25000 },
    } as unknown as UndoSnapshot)
    const enqueue = vi.fn()
    const action = buildUndoAction(snapshots, op('loan', 'update', 'loan-1', { annualRatePercent: 9 }), undefined, enqueue)

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('loan', 'update', 'loan-1', expect.objectContaining({
      annualRatePercent: 4.5,
      termPeriods: 60,
    }))
  })

  it('recreates a deleted loan from the persisted payload snapshot', () => {
    const enqueue = vi.fn()
    // No in-memory snapshot: this is the post-reload path, served by op.payload.undoSnapshot.
    const action = buildUndoAction(new Map(), op('loan', 'delete', 'loan-1', {
      name: 'Car loan',
      undoSnapshot: { id: 'loan-1', name: 'Car loan', openingPrincipal: 30000 },
    }), undefined, enqueue)

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('loan', 'add', 'loan-1', expect.objectContaining({ openingPrincipal: 30000 }))
  })

  // A loan repayment is server-authoritative and reversible through its own endpoint, but the
  // success toast used to offer nothing -- so the only way back from a mis-entered advance
  // repayment was to find the rows and unpick them by hand.
  it('offers Undo for an advance repayment through the returned repayment action', () => {
    const enqueue = vi.fn()
    const action = buildUndoAction(
      new Map(),
      op('loan', 'advanceRepayment', 'loan-1', { cycles: 2, name: 'Car loan' }),
      { actionId: 'action-7', kind: 'AdvanceCycles' } as never,
      enqueue,
    )

    action?.onAction()
    // Keyed by the repayment action; the loan id rides in the payload because the projection
    // attributes the pending undo by loanId, not by targetId.
    expect(enqueue).toHaveBeenCalledWith('loan', 'undoRepayment', 'action-7', expect.objectContaining({
      loanId: 'loan-1',
      name: 'Car loan',
    }))
  })

  it('offers Undo for a full settlement through the returned repayment action', () => {
    const enqueue = vi.fn()
    const action = buildUndoAction(
      new Map(),
      op('loan', 'fullSettlement', 'loan-2', { amount: 1200, name: 'Bike loan' }),
      { actionId: 'action-9', kind: 'FullSettlement' } as never,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('loan', 'undoRepayment', 'action-9', expect.objectContaining({
      loanId: 'loan-2',
    }))
  })

  // Without an action id there is nothing to reverse. Offering an Undo button that cannot work is
  // worse than offering none.
  it('offers no repayment Undo when the server returned no action id', () => {
    expect(buildUndoAction(
      new Map(),
      op('loan', 'advanceRepayment', 'loan-1', { cycles: 1 }),
      { kind: 'AdvanceCycles' } as never,
      vi.fn(),
    )).toBeUndefined()
    expect(buildUndoAction(
      new Map(),
      op('loan', 'fullSettlement', 'loan-1', { amount: 10 }),
      undefined,
      vi.fn(),
    )).toBeUndefined()
  })

  it('releases a snapshot so a failed op cannot supply the next edit with a stale before-state', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    const v0 = { id: '1', name: 'v0', limit: 1 } as unknown as UndoSnapshot
    const v1 = { id: '1', name: 'v1', limit: 2 } as unknown as UndoSnapshot
    snapshotForUndo(snapshots, 'taxReliefCategory', '1', v0)

    // Capture is first-write-wins, so without the release the second edit keeps pointing at v0
    // and its Undo would revert past the edit the user actually kept.
    releaseUndoSnapshot(snapshots, 'taxReliefCategory', '1')
    snapshotForUndo(snapshots, 'taxReliefCategory', '1', v1)

    expect(snapshots.get('taxReliefCategory:1')).toMatchObject({ name: 'v1' })
  })

  it('follows a server-assigned id so an in-flight edit keeps its Undo', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    snapshotForUndo(snapshots, 'savingsGoal', '-5', { id: -5, name: 'Before' } as unknown as UndoSnapshot)

    remapUndoSnapshotTarget(snapshots, 'savingsGoal', '-5', '42')

    expect(snapshots.has('savingsGoal:-5')).toBe(false)
    const enqueue = vi.fn()
    buildUndoAction(snapshots, op('savingsGoal', 'update', '42'), undefined, enqueue)?.onAction()
    expect(enqueue).toHaveBeenCalledWith('savingsGoal', 'update', '42', expect.objectContaining({ name: 'Before' }))
  })

  it('restores the previous due date when undoing a bill toggle', () => {
    const snapshots = new Map<string, UndoSnapshot>()
    snapshotForUndo(snapshots, 'recurringPayment', 'rp-1', {
      id: 'rp-1', name: 'Rent', active: false, nextDueDate: '2026-03-01', trackedFrom: '2026-03-01',
    } as unknown as UndoSnapshot)
    const enqueue = vi.fn()
    const action = buildUndoAction(
      snapshots,
      op('recurringPayment', 'toggle', 'rp-1', { active: true, name: 'Rent', nextDueDate: '2026-09-01', trackedFrom: '2026-08-10' }),
      undefined,
      enqueue,
    )

    action?.onAction()
    expect(enqueue).toHaveBeenCalledWith('recurringPayment', 'toggle', 'rp-1', expect.objectContaining({
      active: false,
      nextDueDate: '2026-03-01',
      trackedFrom: '2026-03-01',
    }))
  })

  it('puts a deleted salary back into the accounts it was paid into, as the server held it', () => {
    const enqueue = vi.fn()
    const loaded = {
      id: 'salary', date: '2026-06-15', description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 1000,
      splitAccountIds: { Essentials: 'old', Growth: 'growth', Stability: 'stability', Rewards: 'rewards' },
    }
    const deleted = {
      ...loaded, amount: 1200, splitAccountIds: { Essentials: 'essentials', Growth: 'growth', Rewards: 'rewards' },
    } as unknown as DispatchResult
    const expected = {
      amount: 1200, splitAccountIds: { Essentials: 'essentials', Growth: 'growth', Stability: 'stability', Rewards: 'rewards' },
    }

    buildUndoAction(new Map(), op('transaction', 'delete', 'salary', { undoSnapshot: loaded }), deleted, enqueue)?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('transaction', 'add', 'salary', expect.objectContaining(expected))

    buildUndoAction(
      new Map(),
      op('transaction', 'bulkDelete', 'bulk-1', { transactionIds: ['salary'], transactions: [loaded] }),
      { deleted: [deleted], restored: [] } as unknown as DispatchResult,
      enqueue,
    )?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('transaction', 'bulkRestore', 'bulk-1', { transactions: [expect.objectContaining(expected)] })
  })

  it('still undoes a delete when the server answers with nothing, as an older one does', () => {
    const enqueue = vi.fn()
    const before = { id: 'tx-1', date: '2026-06-15', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -10 }
    buildUndoAction(new Map(), op('transaction', 'delete', 'tx-1', { undoSnapshot: before }), undefined, enqueue)?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('transaction', 'add', 'tx-1', before)
  })

  it('offers to undo the delete of an entry this device never had loaded', () => {
    const enqueue = vi.fn()
    const deleted = { id: 'tx-1', date: '2026-06-15', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -10 }
    buildUndoAction(new Map(), op('transaction', 'delete', 'tx-1', {}), deleted as DispatchResult, enqueue)?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('transaction', 'add', 'tx-1', expect.objectContaining({ amount: -10 }))
  })

  it('takes back a reimbursement that an edit added to a salary that never had an answer', () => {
    const enqueue = vi.fn()
    const before = { id: 'salary', date: '2026-06-15', description: 'Salary', category: 'Salary', ledgerCategory: 'Income', amount: 1000 }
    buildUndoAction(new Map(), op('transaction', 'update', 'salary', { stabilityRecoveryTopUpAmount: 80, undoSnapshot: before }), undefined, enqueue)?.onAction()
    expect(enqueue).toHaveBeenLastCalledWith('transaction', 'update', 'salary', {
      ...before,
      stabilityRecoveryTopUpAmount: 0,
      // Sent as what this device last saw, so a change made elsewhere since is not undone with it.
      undoSnapshot: { ...before, stabilityRecoveryTopUpAmount: 80 },
    })
  })
})
