import { describe, it, expect, vi } from 'vitest'

// Mock the API layer so we can assert exactly what each DISPATCH handler forwards
// without loading the API client in this unit test.
vi.mock('./api', () => ({
  toggleRecurringPayment: vi.fn(async () => ({})),
  addRecurringPayment: vi.fn(),
  deleteRecurringPayment: vi.fn(),
  updateTransaction: vi.fn(async () => undefined),
  updateRecurringPayment: vi.fn(async () => ({})),
  updateWishlistItem: vi.fn(async () => undefined),
  deleteWishlistItem: vi.fn(async () => undefined),
  addWishlistItem: vi.fn(async () => ({ id: 1 })),
  updateRecurringPaymentReminder: vi.fn(async () => undefined),
  payRecurringPaymentEarly: vi.fn(async () => ({
    transaction: { id: 'tx-payearly-1' },
    settledOccurrenceDate: '2026-08-01',
    nextOccurrenceDate: '2026-09-01',
  })),
  settleRecurringOccurrence: vi.fn(async () => ({ occurrence: {}, transaction: null, nextOccurrenceDate: null })),
  applyCategoryCleanup: vi.fn(async () => ({ appliedCount: 1, undoActions: [] })),
}))

vi.mock('./api/transactionBulk', () => ({
  bulkDeleteTransactions: vi.fn(async () => ({ deleted: [], restored: [] })),
  bulkRestoreTransactions: vi.fn(async () => ({ deleted: [], restored: [] })),
  dispatchBulkTransaction: vi.fn(async () => ({ deleted: [], restored: [] })),
}))

// Savings goals are dispatched through a dynamic import of their own module (it is kept out of the
// eager api barrel), so the mock has to target that module rather than './api'.
vi.mock('./api/savingsGoals', () => ({
  addSavingsGoal: vi.fn(async () => ({ id: 1 })),
  updateSavingsGoal: vi.fn(async () => undefined),
  deleteSavingsGoal: vi.fn(async () => undefined),
}))

vi.mock('./api/loans', () => ({
  updateLoan: vi.fn(async () => ({})),
}))

vi.mock('./api/documents', () => ({
  addTaxReliefCategory: vi.fn(async () => ({ id: 'server-relief', name: 'Education', limit: 1000 })),
  updateTaxReliefCategory: vi.fn(async () => ({ id: 'education', name: 'Learning', limit: 1200 })),
  deleteTaxReliefCategory: vi.fn(async () => undefined),
  saveTaxReliefSharedCap: vi.fn(async () => undefined),
}))

import { applyOpsToList, createLocalNumericId, enqueue, projectFinancialSetting, projectSettingPreference, WELL_FORMED_ENTITY_KINDS, type QueuedOp } from './outbox'
import { ENTITY_LABELS, getSyncSuccessToast } from './outboxToasts'
import { DISPATCH } from './outboxDispatch'
import * as api from './api'
import * as transactionBulkApi from './api/transactionBulk'
import * as savingsGoalsApi from './api/savingsGoals'
import * as loansApi from './api/loans'
import * as documentsApi from './api/documents'
import { buildUndoAction } from './undo'

interface TestItem {
  id: string | number
  name: string
  date?: string
  postedAt?: string
  description?: string
  category?: string
  ledgerCategory?: string
  amount?: number
  dueDate?: number
  paymentMode?: string
  wishlistItemId?: number
  recurringPaymentId?: string | null
  recurringOccurrenceDate?: string | null
  nextDueDate?: string | null
  createdAt?: string
  type?: string
  active?: boolean
  isActive?: boolean
  isPurchased?: boolean
  purchasedAt?: string
  purchaseTransactionId?: string | null
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

function makeOp(overrides: Partial<QueuedOp>): QueuedOp {
  return {
    id: 'op-1',
    entity: 'transaction',
    type: 'update',
    targetId: '1',
    createdAt: 0,
    retryCount: 0,
    ...overrides,
  }
}

it('moves offline focus to a newly added reward', () => {
  const existing = [{ id: 1, name: 'Older reward', isActive: true }]
  const add = makeOp({ entity: 'wishlistItem', type: 'add', targetId: '-2', payload: { name: 'New reward', isActive: true } })

  expect(applyOpsToList(existing, [add], 'wishlistItem').filter(item => item.isActive).map(item => item.id))
    .toEqual([-2])
})

describe('DISPATCH idempotency wiring', () => {
  it('keeps every entity registered for labels, persisted-op validation, and dispatch', () => {
    for (const entity of Object.keys(ENTITY_LABELS)) {
      expect(WELL_FORMED_ENTITY_KINDS).toContain(entity)
      expect(Object.keys(DISPATCH).some(key => key.startsWith(`${entity}:`))).toBe(true)
    }
    for (const entity of WELL_FORMED_ENTITY_KINDS) {
      expect(ENTITY_LABELS[entity]).toBeTruthy()
    }
  })

  it('dispatches a bulk transaction operation as one API request', async () => {
    const snapshot = { id: 'tx-1', date: '2026-08-08', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -10 }
    await DISPATCH['transaction:bulkDelete'](makeOp({
      entity: 'transaction', type: 'bulkDelete', targetId: 'bulk-1', payload: { transactionIds: ['tx-1'], transactions: [snapshot] },
    }))
    await DISPATCH['transaction:bulkRestore'](makeOp({
      entity: 'transaction', type: 'bulkRestore', targetId: 'bulk-1', payload: { transactions: [snapshot] },
    }))
    expect(transactionBulkApi.dispatchBulkTransaction).toHaveBeenNthCalledWith(1, expect.objectContaining({ type: 'bulkDelete' }))
    expect(transactionBulkApi.dispatchBulkTransaction).toHaveBeenNthCalledWith(2, expect.objectContaining({ type: 'bulkRestore' }))
  })
  it('forwards the absolute active state for a recurring toggle so retries are idempotent', async () => {
    await DISPATCH['recurringPayment:toggle'](makeOp({
      entity: 'recurringPayment', type: 'toggle', targetId: 'rec-1', payload: { active: false },
    }))
    expect(api.toggleRecurringPayment).toHaveBeenCalledWith('rec-1', false, expect.any(String))
  })

  it('omits the active arg for a legacy toggle op with no payload (server relative-flips)', async () => {
    await DISPATCH['recurringPayment:toggle'](makeOp({
      entity: 'recurringPayment', type: 'toggle', targetId: 'rec-1', payload: undefined,
    }))
    expect(api.toggleRecurringPayment).toHaveBeenCalledWith('rec-1', undefined, expect.any(String))
  })

  it('says which day a bill was added, changed, paused or deleted, however late it is sent', async () => {
    const made = { entity: 'recurringPayment', targetId: 'rec-1', createdAt: Date.parse('2026-12-27T17:00:00.000Z') } as const
    await DISPATCH['recurringPayment:add'](makeOp({ ...made, type: 'add', payload: { name: 'Water' } }))
    await DISPATCH['recurringPayment:update'](makeOp({ ...made, type: 'update', payload: { name: 'Water' } }))
    await DISPATCH['recurringPayment:toggle'](makeOp({ ...made, type: 'toggle', payload: { active: false } }))
    await DISPATCH['recurringPayment:delete'](makeOp({ ...made, type: 'delete' }))

    // Past midnight in Malaysia, though still the 27th in UTC.
    expect(vi.mocked(api.addRecurringPayment).mock.lastCall?.[1]).toBe('2026-12-28')
    expect(vi.mocked(api.updateRecurringPayment).mock.lastCall?.[3]).toBe('2026-12-28')
    expect(vi.mocked(api.toggleRecurringPayment).mock.lastCall?.[2]).toBe('2026-12-28')
    expect(vi.mocked(api.deleteRecurringPayment).mock.lastCall?.[1]).toBe('2026-12-28')
  })

  it('passes the stable op id as the wishlist add idempotency key', async () => {
    await DISPATCH['wishlistItem:add'](makeOp({
      id: 'op-stable-1', entity: 'wishlistItem', type: 'add', targetId: '-42', payload: { name: 'Camera' },
    }))
    expect(api.addWishlistItem).toHaveBeenCalledWith({ name: 'Camera' }, 'op-stable-1')
  })

  it('passes the stable op id as the savings goal add idempotency key', async () => {
    await DISPATCH['savingsGoal:add'](makeOp({
      id: 'op-stable-2', entity: 'savingsGoal', type: 'add', targetId: '-99', payload: { name: 'Car service' },
    }))
    expect(savingsGoalsApi.addSavingsGoal).toHaveBeenCalledWith({ name: 'Car service' }, 'op-stable-2')
  })

  it('coerces the savings goal target id to a number for update and delete', async () => {
    await DISPATCH['savingsGoal:update'](makeOp({
      entity: 'savingsGoal', type: 'update', targetId: '7', payload: { name: 'Car service' },
    }))
    await DISPATCH['savingsGoal:delete'](makeOp({
      entity: 'savingsGoal', type: 'delete', targetId: '7',
    }))
    expect(savingsGoalsApi.updateSavingsGoal).toHaveBeenCalledWith(7, { name: 'Car service' }, undefined)
    expect(savingsGoalsApi.deleteSavingsGoal).toHaveBeenCalledWith(7)
  })

  it('strips the local undo snapshot from a savings goal update body', async () => {
    await DISPATCH['savingsGoal:update'](makeOp({
      entity: 'savingsGoal',
      type: 'update',
      targetId: '7',
      payload: { name: 'Car service', undoSnapshot: { id: 7, name: 'Old name' } },
    }))
    // undoSnapshot is local bookkeeping for the Undo toast; sending it would put a nested copy of
    // the goal into the request body. It goes along on its own, as what the edit was made from.
    expect(savingsGoalsApi.updateSavingsGoal).toHaveBeenCalledWith(7, { name: 'Car service' }, { id: 7, name: 'Old name' })
  })

  // The server compares an edit with what this device had, to keep what another device changed.
  // Sending the edit without it reads as "everything on this form was changed here".
  it.each([
    ['transaction', 'tx-1', api.updateTransaction],
    ['recurringPayment', 'rp-1', api.updateRecurringPayment],
    ['loan', 'loan-1', loansApi.updateLoan],
    ['wishlistItem', '7', api.updateWishlistItem],
    ['savingsGoal', '7', savingsGoalsApi.updateSavingsGoal],
  ])('sends an edited %s with what it looked like before the edit, beside the body', async (entity, targetId, send) => {
    const before = { name: 'Before' }
    await DISPATCH[`${entity}:update`](makeOp({ entity, type: 'update', targetId, payload: { name: 'After', undoSnapshot: before } } as Partial<QueuedOp>))
    const call = vi.mocked(send as (...args: unknown[]) => unknown).mock.calls.at(-1)
    expect(call?.slice(1, 3)).toEqual([{ name: 'After' }, before])
  })

  it('lets the server keep a reward that was claimed elsewhere when an open one is deleted', async () => {
    await DISPATCH['wishlistItem:delete'](makeOp({ entity: 'wishlistItem', type: 'delete', targetId: '7', payload: { undoSnapshot: { id: 7, isPurchased: false } } }))
    expect(api.deleteWishlistItem).toHaveBeenLastCalledWith(7, true)
    await DISPATCH['wishlistItem:delete'](makeOp({ entity: 'wishlistItem', type: 'delete', targetId: '7', payload: { undoSnapshot: { id: 7, isPurchased: true } } }))
    expect(api.deleteWishlistItem).toHaveBeenLastCalledWith(7, false)
  })

  it('registers a dispatch handler for every savings goal op the UI can queue', () => {
    // The three ops the goal UI enqueues. Money movement (contribute/fund/complete) is
    // deliberately online-only, so it must NOT appear here.
    for (const key of ['savingsGoal:add', 'savingsGoal:update', 'savingsGoal:delete', 'savingsGoal:restore']) {
      expect(typeof DISPATCH[key]).toBe('function')
    }
    expect(DISPATCH['savingsGoal:contribute']).toBeUndefined()
  })

  it('dispatches reminder updates through the shared outbox payload', async () => {
    await DISPATCH['recurringPayment:reminder'](makeOp({
      entity: 'recurringPayment', type: 'reminder', targetId: 'rp-1',
      payload: { reminderEnabled: true, reminderMode: 'Daily', reminderLeadDays: 7 },
    }))
    expect(api.updateRecurringPaymentReminder).toHaveBeenCalledWith('rp-1', {
      enabled: true,
      mode: 'Daily',
      leadDays: 7,
    })
  })

  it('passes the outbox operation id as the pay-early idempotency key', async () => {
    await DISPATCH['recurringPayment:payEarly'](makeOp({
      id: 'op-pay-early', entity: 'recurringPayment', type: 'payEarly', targetId: 'rp-1',
      payload: { occurrenceDate: '2026-08-01', accountId: 'acct-essentials' },
    }))
    expect(api.payRecurringPaymentEarly).toHaveBeenCalledWith('rp-1', '2026-08-01', 'acct-essentials', 'op-pay-early')
  })

  it('dispatches category cleanup actions through the shared outbox', async () => {
    const actions = [{ type: 'merge' as const, categories: ['Old'], targetCategory: 'New' }]
    await DISPATCH['category:cleanup'](makeOp({
      entity: 'category', type: 'cleanup', targetId: 'suggestion-1', payload: { actions },
    }))
    expect(api.applyCategoryCleanup).toHaveBeenCalledWith(actions)
  })

  it('dispatches tax relief category CRUD with the tax year kept in the queued payload', async () => {
    await DISPATCH['taxReliefCategory:add'](makeOp({
      entity: 'taxReliefCategory', type: 'add', targetId: 'local-relief',
      payload: { taxYear: 2026, name: 'Education', limit: 1000 },
    }))
    await DISPATCH['taxReliefCategory:update'](makeOp({
      entity: 'taxReliefCategory', type: 'update', targetId: 'education',
      payload: { taxYear: 2026, name: 'Learning', limit: 1200, undoSnapshot: { id: 'education', name: 'Education', limit: 1000 } },
    }))
    await DISPATCH['taxReliefCategory:delete'](makeOp({
      entity: 'taxReliefCategory', type: 'delete', targetId: 'education', payload: { taxYear: 2026 },
    }))

    expect(documentsApi.addTaxReliefCategory).toHaveBeenCalledWith(2026, { name: 'Education', limit: 1000 })
    expect(documentsApi.updateTaxReliefCategory).toHaveBeenCalledWith(
      2026, 'education', { name: 'Learning', limit: 1200 }, { id: 'education', name: 'Education', limit: 1000 },
    )
    expect(documentsApi.deleteTaxReliefCategory).toHaveBeenCalledWith(2026, 'education')
  })

  it('puts a restored relief back under its shared cap', async () => {
    await DISPATCH['taxReliefCategory:add'](makeOp({
      entity: 'taxReliefCategory', type: 'add', targetId: 'local-relief',
      payload: { taxYear: 2026, name: 'Education', limit: 1000, sharedCapId: 'cap-1' },
    }))
    expect(documentsApi.addTaxReliefCategory).toHaveBeenLastCalledWith(2026, { name: 'Education', limit: 1000, sharedCapId: 'cap-1' })
  })

  it('dispatches shared caps with their year, id and reliefs', async () => {
    const payload = { taxYear: 2026, name: 'Medical', limit: 500, categoryIds: ['a', 'b'] }
    const seen = { id: 'cap-1', name: 'Health', limit: 400, categoryIds: ['a'] }
    const send = (type: 'add' | 'update' | 'delete') =>
      DISPATCH[`taxReliefSharedCap:${type}`](makeOp({
        entity: 'taxReliefSharedCap', type, targetId: 'cap-1',
        payload: type === 'update' ? { ...payload, undoSnapshot: seen } : payload,
      }))
    await send('add')
    await send('update')
    await send('delete')

    const input = { name: 'Medical', limit: 500, categoryIds: ['a', 'b'] }
    expect(vi.mocked(documentsApi.saveTaxReliefSharedCap).mock.calls).toEqual([
      ['POST', 2026, 'cap-1', input, undefined], ['PATCH', 2026, 'cap-1', input, seen], ['DELETE', 2026, 'cap-1', undefined, undefined],
    ])
  })
})

describe('sync success toast copy', () => {
  it('keeps selected-cycle navigation silent', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'settings',
      type: 'update',
      targetId: 'selectedPeriod',
      payload: { selectedMonth: 'Jul', selectedYear: 2026 },
    }))).toBeNull()
  })

  it('uses one count-based toast for a bulk delete', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'transaction',
      type: 'bulkDelete',
      targetId: 'bulk-1',
      payload: { transactionIds: ['tx-1', 'tx-2'] },
    }))).toEqual({
      title: 'Transactions Deleted',
      message: '2 transactions were deleted.',
      tone: 'success',
    })
  })
  it.each([
    ['category', 'add', { name: 'Food' }, 'Category Added', '"Food" was added.'],
    ['category', 'delete', { name: 'Food' }, 'Category Deleted', '"Food" was deleted.'],
    ['transaction', 'delete', { description: 'Lunch' }, 'Transaction Deleted', '"Lunch" was deleted.'],
    ['recurringPayment', 'delete', { name: 'Netflix' }, 'Recurring Payment Deleted', '"Netflix" was deleted.'],
  ] as const)('includes the item name for %s:%s', (entity, type, payload, title, message) => {
    expect(getSyncSuccessToast(makeOp({ entity, type, payload }))).toEqual({
      title,
      message,
      tone: 'success',
    })
  })

  it('says the attached documents are unrecoverable when the delete removed them', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'transaction',
      type: 'delete',
      payload: { description: 'Lunch', deletedDocumentCount: 2 },
    }))).toEqual({
      title: 'Transaction Deleted',
      message: '"Lunch" was deleted. 2 attached documents were deleted for good — undo cannot bring them back.',
      tone: 'success',
    })
  })

  it('leaves the delete copy alone when the documents were only detached', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'transaction',
      type: 'delete',
      payload: { description: 'Lunch' },
    }))?.message).toBe('"Lunch" was deleted.')
  })

  it('keeps the item name in the undo confirmation', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'transaction',
      type: 'add',
      payload: { description: 'Lunch' },
      isUndo: true,
    }))).toEqual({
      title: 'Undo successful',
      message: 'The change to "Lunch" was undone.',
      tone: 'success',
    })
  })

  it('uses the same record-first shape for an undone wishlist purchase', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'wishlistItem',
      type: 'unpurchase',
      payload: { name: 'Headphones' },
    }))).toEqual({
      title: 'Reward Purchase Undone',
      message: '"Headphones" was unmarked as purchased.',
      tone: 'success',
    })
  })

  it('keeps setting sync copy in the shared entity/action format', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'settings',
      type: 'update',
      targetId: 'darkMode',
      payload: { darkMode: true },
    }))).toEqual({
      title: 'Settings Updated',
      message: '"Theme" was set to Night. Synced to the server.',
      tone: 'success',
    })
  })
})

describe('projectSettingPreference', () => {
  it('keeps the latest queued privacy choice over a stale dashboard response', () => {
    const ops = [
      makeOp({
        id: 'privacy-old',
        entity: 'settings',
        type: 'update',
        targetId: 'hideSensitive',
        payload: { hideSensitive: true },
        createdAt: 10,
      }),
      makeOp({
        id: 'privacy-new',
        entity: 'settings',
        type: 'update',
        targetId: 'hideSensitive',
        payload: { hideSensitive: false },
        createdAt: 20,
      }),
    ]

    expect(projectSettingPreference('hideSensitive', true, ops)).toBe(false)
  })

  it('uses the server preference when no local privacy write is active', () => {
    expect(projectSettingPreference('hideSensitive', false, [
      makeOp({ entity: 'settings', targetId: 'darkMode', payload: { darkMode: true } }),
    ])).toBe(false)
  })
})

describe('bulk transaction projection', () => {
  const rows: TestItem[] = [
    { id: 'tx-1', name: 'Salary', description: 'Salary', amount: 100, category: 'Income', ledgerCategory: 'Income' },
    { id: 'tx-1-split-essentials', name: 'Essentials', description: 'Essentials', amount: 50, category: 'Income', ledgerCategory: 'Transfer: Essentials' },
    { id: 'tx-2', name: 'Lunch', description: 'Lunch', amount: -10, category: 'Food', ledgerCategory: 'Essentials' },
  ]

  it('keeps every selected row visible with deleting state until sync completes', () => {
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkDelete',
      targetId: 'bulk-1',
      payload: { transactionIds: ['tx-1', 'tx-2'], transactions: [rows[0], rows[2]] },
    })
    const pending = applyOpsToList(rows, [op], 'transaction')
    expect(pending).toHaveLength(3)
    expect(pending.every(row => row.isPendingDelete && row.isPendingSync)).toBe(true)
    const completed = applyOpsToList(rows, [{ ...op, isCompleted: true }], 'transaction')
    expect(completed).toEqual([])
  })

  it('passes the optimistic transaction identity through occurrence settlement', async () => {
    await DISPATCH['recurringOccurrence:settle'](makeOp({
      id: 'op-settle', entity: 'recurringOccurrence', type: 'settle', targetId: 'rp-1:2026-08-01',
      payload: {
        recurringPaymentId: 'rp-1',
        occurrenceDate: '2026-08-01',
        status: 'Paid',
        paidDate: '2026-07-30',
        accountId: 'acct-essentials',
        optimisticTransaction: { id: 'tx-client', postedAt: '2026-07-30T12:00:00.000Z' },
      },
    }))
    expect(api.settleRecurringOccurrence).toHaveBeenCalledWith(
      'rp-1',
      '2026-08-01',
      'Paid',
      '2026-07-30',
      'acct-essentials',
      'op-settle',
      'tx-client',
      '2026-07-30T12:00:00.000Z',
      undefined,
    )
  })

  it('sends the put-back answer of a bill or a loan repayment that came out of the fund', async () => {
    const reload = { stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 6 }
    await DISPATCH['recurringOccurrence:settle'](makeOp({
      id: 'op-fund', entity: 'recurringOccurrence', type: 'settle', targetId: 'rp-1:2026-08-01',
      payload: {
        recurringPaymentId: 'rp-1', occurrenceDate: '2026-08-01', status: 'Paid', paidDate: '2026-07-30', accountId: 'acct-fund',
        optimisticTransaction: { id: 'tx-fund', postedAt: '2026-07-30T12:00:00.000Z', ...reload },
      },
    }))
    expect(api.settleRecurringOccurrence).toHaveBeenLastCalledWith(
      'rp-1', '2026-08-01', 'Paid', '2026-07-30', 'acct-fund', 'op-fund', 'tx-fund', '2026-07-30T12:00:00.000Z',
      undefined, undefined, reload,
    )
  })

  // The server moves an income parent's generated split rows with it, so the projection has to
  // land them on the new date too -- it re-derives them from the parent rather than being told.
  it('moves an income parent and its generated split rows to the new date together', () => {
    const dated = rows.map(row => ({ ...row, date: '2026-08-01' }))
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkMove',
      targetId: 'move-1',
      payload: {
        moves: [{ id: 'tx-1', targetDate: '2026-09-03' }],
        beforeSnapshots: [{ id: 'tx-1', date: '2026-08-01' }],
      },
    })

    const moved = applyOpsToList<TestItem>(dated, [op], 'transaction', {
      incomeAllocations: { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1 },
    })

    expect(moved.find(row => row.id === 'tx-1')).toMatchObject({ date: '2026-09-03', isPendingSync: true })
    const split = moved.find(row => String(row.id).startsWith('tx-1-split-'))
    expect(split).toMatchObject({ date: '2026-09-03' })
    expect(moved.find(row => row.id === 'tx-2')).toMatchObject({ date: '2026-08-01' })

    // The bulk targetId is synthetic, so the row itself has to carry the operation id for the
    // per-row syncing badge to resolve -- otherwise the parent is the only row with no status.
    expect(moved.find(row => row.id === 'tx-1')).toMatchObject({ pendingSyncOperationId: 'op-1' })
  })

  // The operation stays in activeOps with isCompleted until the refresh that replaces these rows
  // succeeds, so the projection has to keep holding them there rather than dropping them.
  it('still projects a moved parent and its split rows once the move completes', () => {
    const dated = rows.map(row => ({ ...row, date: '2026-08-01' }))
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkMove',
      targetId: 'move-1',
      isCompleted: true,
      payload: {
        moves: [{ id: 'tx-1', targetDate: '2026-09-03' }],
        beforeSnapshots: [{ id: 'tx-1', date: '2026-08-01' }],
      },
    })

    const moved = applyOpsToList<TestItem>(dated, [op], 'transaction', {
      incomeAllocations: { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1 },
    })

    expect(moved.find(row => row.id === 'tx-1')).toMatchObject({ date: '2026-09-03', isPendingSync: false })
    expect(moved.filter(row => String(row.id).startsWith('tx-1-split-')).length).toBeGreaterThan(0)
    expect(moved.every(row => String(row.id).startsWith('tx-1-split-') ? row.date === '2026-09-03' : true)).toBe(true)
  })

  // A move changes one field. Replacing the row from the snapshot captured when the checkbox was
  // ticked showed a stale amount, description and category until the next refresh, and recorded a
  // date the row never had for undo to restore.
  it('moves a row without reverting fields edited since it was selected', () => {
    const live = { ...rows[2], date: '2026-08-01', amount: -500, description: 'Coffee machine' }
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkMove',
      targetId: 'move-1',
      payload: {
        moves: [{ id: 'tx-2', targetDate: '2026-09-03' }],
        beforeSnapshots: [{ id: 'tx-2', date: '2026-08-01' }],
        transactions: [{ ...rows[2], date: '2026-08-01', amount: -10, description: 'Lunch' }],
      },
    })

    const moved = applyOpsToList<TestItem>([live], [op], 'transaction', {
      incomeAllocations: { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1 },
    })

    expect(moved.find(row => row.id === 'tx-2')).toMatchObject({
      date: '2026-09-03',
      amount: -500,
      description: 'Coffee machine',
      isPendingSync: true,
    })
  })

  // Undoing a move from the page the rows left means the parent is no longer in the base list, and
  // an `update` against a row that is absent is a silent no-op.
  it('re-inserts a moved parent from its snapshot when the row is no longer in the list', () => {
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkMove',
      targetId: 'move-1',
      payload: {
        moves: [{ id: 'tx-1', targetDate: '2026-08-01' }],
        beforeSnapshots: [{ id: 'tx-1', date: '2026-09-03' }],
        transactions: [{ ...rows[0], date: '2026-09-03' }],
      },
    })

    const undone = applyOpsToList<TestItem>([rows[2]], [op], 'transaction', {
      incomeAllocations: { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1 },
    })

    expect(undone.find(row => row.id === 'tx-1')).toMatchObject({
      date: '2026-08-01',
      isPendingSync: true,
      pendingSyncOperationId: 'op-1',
    })
    expect(undone.filter(row => String(row.id).startsWith('tx-1-split-')).length).toBeGreaterThan(0)
  })

  it('restores parent rows and regenerates split rows', () => {
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkRestore',
      targetId: 'bulk-1',
      payload: { transactions: [rows[0]] },
      isUndo: true,
    })
    const restored = applyOpsToList<TestItem>([], [op], 'transaction', {
      incomeAllocations: { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1 },
    })
    expect(restored.find(row => row.id === 'tx-1')).toMatchObject({ isPendingSync: true, pendingSyncOperationId: op.id })
    expect(restored.some(row => row.id === 'tx-1-split-Essentials')).toBe(true)
  })
})

describe('bulk transaction undo', () => {
  it('queues one restore operation containing the server snapshots', () => {
    const enqueued: unknown[] = []
    const op = makeOp({
      entity: 'transaction',
      type: 'bulkDelete',
      targetId: 'bulk-1',
      payload: { transactionIds: ['tx-1'] },
    })
    const snapshot = { id: 'tx-1', date: '2026-08-08', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -10 }
    const action = buildUndoAction(new Map(), op, { deleted: [snapshot], restored: [] }, (_entity, type, targetId, payload) => {
      enqueued.push({ type, targetId, payload })
    })

    expect(action?.label).toBe('Undo')
    action?.onAction()
    expect(enqueued).toEqual([{ type: 'bulkRestore', targetId: 'bulk-1', payload: { transactions: [snapshot] } }])
  })
})

describe('projectFinancialSetting', () => {
  it('ignores legacy budget preference fields and projects an explicit system theme', () => {
    const budget = makeOp({
      entity: 'settings', targetId: 'settings', payload: { darkMode: true, hideSensitive: false },
    })
    const resetTheme = makeOp({
      entity: 'settings', targetId: 'darkMode', payload: { darkMode: null },
    })
    expect(projectSettingPreference('hideSensitive', true, [budget])).toBe(true)
    expect(projectSettingPreference('darkMode', false, [budget, resetTheme])).toBeNull()
  })

  it('lets a budget save write budget rules only, whatever else an older undo carried', () => {
    const undo = makeOp({
      entity: 'settings', targetId: 'settings', type: 'update',
      payload: { cycleDay: 28, selectedMonth: 'November', selectedYear: 2026, lastSummaryCycleSeen: '2026-11', planHistory: [], undoSnapshot: { cycleDay: 25 } },
    })
    const server = { cycleDay: 25, selectedMonth: 'December', selectedYear: 2026, lastSummaryCycleSeen: '2026-12' } as never
    expect(projectFinancialSetting(server, [undo])).toEqual({ cycleDay: 28, selectedMonth: 'December', selectedYear: 2026, lastSummaryCycleSeen: '2026-12' })
    expect(projectSettingPreference('selectedMonth', 'December', [undo])).toBe('December')
  })

  it('projects all queued settings in order over a stale server snapshot', () => {
    const server = {
      targetStabilityFund: 1000,
      selectedMonth: 'July',
      selectedYear: 2026,
      essentialsAlloc: 50,
      growthAlloc: 20,
      stabilityAlloc: 20,
      rewardsAlloc: 10,
      cycleDay: 1,
      darkMode: false,
      hideSensitive: true,
      currency: 'MYR',
      lastSummaryCycleSeen: null,
    }
    const ops = [
      makeOp({
        id: 'settings',
        entity: 'settings',
        type: 'update',
        targetId: 'settings',
        payload: { currency: 'USD', cycleDay: 15 },
        createdAt: 10,
      }),
      makeOp({
        id: 'theme',
        entity: 'settings',
        type: 'update',
        targetId: 'darkMode',
        payload: { darkMode: true },
        createdAt: 20,
      }),
      makeOp({
        id: 'summary',
        entity: 'settings',
        type: 'update',
        targetId: 'summarySeen',
        payload: { cycleKey: '2026-07' },
        createdAt: 30,
      }),
    ]

    expect(projectFinancialSetting(server, ops)).toMatchObject({
      currency: 'USD',
      cycleDay: 15,
      darkMode: true,
      hideSensitive: true,
      lastSummaryCycleSeen: '2026-07',
    })
  })
})

describe('applyOpsToList — savings goals', () => {
  it('gives an optimistically added goal a numeric id so pace math still works offline', () => {
    // Persisted queues can contain placeholders created by older app versions. Leaving one as a
    // string would break every id comparison and the numeric sort in orderForFunding.
    const ops = [makeOp({
      entity: 'savingsGoal', type: 'add', targetId: '-42', payload: { name: 'Car service' },
    })]

    const result = applyOpsToList([] as TestItem[], ops, 'savingsGoal')

    expect(result).toHaveLength(1)
    expect(result[0].id).toBe(-42)
    expect(result[0]).toMatchObject({ name: 'Car service', isPendingSync: true })
  })

  it('merges an update into the matching goal', () => {
    const base: TestItem[] = [{ id: 7, name: 'Car service' }]
    const ops = [makeOp({
      entity: 'savingsGoal', type: 'update', targetId: '7', payload: { name: 'Car service (major)' },
    })]

    const result = applyOpsToList(base, ops, 'savingsGoal')

    expect(result[0]).toMatchObject({ id: 7, name: 'Car service (major)', isPendingSync: true })
  })

  it('marks a deleted goal pending so its earmark stops counting against the pool immediately', () => {
    const base: TestItem[] = [{ id: 7, name: 'Car service' }]
    const ops = [makeOp({ entity: 'savingsGoal', type: 'delete', targetId: '7' })]

    const result = applyOpsToList(base, ops, 'savingsGoal')

    expect(result[0]).toMatchObject({ id: 7, isPendingDelete: true, isPendingSync: true })
  })

  it('collapses an update into an unsent add rather than queuing a second op', () => {
    const addOp = makeOp({
      id: 'op-add', entity: 'savingsGoal', type: 'add', targetId: '-42', payload: { name: 'Car service' },
    })

    const next = enqueue([addOp], 'savingsGoal', 'update', '-42', { name: 'Car service (major)' })

    expect(next).toHaveLength(1)
    expect(next[0]).toMatchObject({ type: 'add', payload: { name: 'Car service (major)' } })
  })

  it('drops an unsent add entirely when the goal is deleted before it syncs', () => {
    const addOp = makeOp({
      id: 'op-add', entity: 'savingsGoal', type: 'add', targetId: '-42', payload: { name: 'Car service' },
    })

    expect(enqueue([addOp], 'savingsGoal', 'delete', '-42')).toEqual([])
  })

  it('labels a savings goal sync toast with the goal name', () => {
    expect(getSyncSuccessToast(makeOp({
      entity: 'savingsGoal', type: 'add', payload: { name: 'Car service' },
    }))).toMatchObject({
      title: 'Savings Goal Added',
      message: '"Car service" was added.',
    })
  })
})

describe('optimistic list ordering', () => {
  it('uses positive numeric placeholders beyond the server integer range', () => {
    const id = createLocalNumericId()

    expect(id).toBeGreaterThan(2_147_483_647)
    expect(Number.isSafeInteger(id)).toBe(true)
  })

  it('keeps an optimistic category in the API alphabetical order', () => {
    const base: TestItem[] = [
      { id: 'cat-a', name: 'Bills' },
      { id: 'cat-c', name: 'Transport' },
    ]
    const ops = [makeOp({
      entity: 'category', type: 'add', targetId: 'cat-b', payload: { name: 'Food' },
    })]

    expect(applyOpsToList(base, ops, 'category').map(item => item.name)).toEqual([
      'Bills',
      'Food',
      'Transport',
    ])
  })

  it('keeps recurring payments in the API name order before view-specific sorting', () => {
    const base: TestItem[] = [
      { id: 'rec-a', name: 'Cloud storage', amount: 10, dueDate: 20 },
      { id: 'rec-c', name: 'Streaming', amount: 10, dueDate: 5 },
    ]
    const ops = [makeOp({
      entity: 'recurringPayment',
      type: 'add',
      targetId: 'rec-b',
      payload: { name: 'Music', amount: 10, dueDate: 15 },
    })]

    expect(applyOpsToList(base, ops, 'recurringPayment').map(item => item.name)).toEqual([
      'Cloud storage',
      'Music',
      'Streaming',
    ])
  })

  it('projects the payment mode onto an optimistic recurring payment', () => {
    // Without this the row renders as auto deduct until the next fetch, which silently withholds
    // Pay Early from a bill the user just told us they pay by hand.
    const ops = [makeOp({
      entity: 'recurringPayment',
      type: 'add',
      targetId: 'rec-b',
      payload: { name: 'Music', amount: 10, dueDate: 15, paymentMode: 'Manual' },
    })]

    const projected = applyOpsToList([] as TestItem[], ops, 'recurringPayment')

    expect(projected[0].paymentMode).toBe('Manual')
    expect(projected[0].isPendingSync).toBe(true)
  })

  it('projects a payment mode change from a queued recurring update', () => {
    const base: TestItem[] = [{ id: 'rec-a', name: 'Gym', amount: 10, paymentMode: 'Manual' }]
    const ops = [makeOp({
      entity: 'recurringPayment',
      type: 'update',
      targetId: 'rec-a',
      payload: { name: 'Gym', amount: 10, paymentMode: 'AutoDeduct' },
    })]

    expect(applyOpsToList(base, ops, 'recurringPayment')[0].paymentMode).toBe('AutoDeduct')
  })

  it('appends optimistic tax relief categories in the API insertion order', () => {
    const base: TestItem[] = [
      { id: 'medical', name: 'Medical' },
      { id: 'education', name: 'Education' },
    ]
    const ops = [
      makeOp({
        id: 'op-relief-1',
        entity: 'taxReliefCategory',
        type: 'add',
        targetId: 'relief-local-1',
        payload: { name: 'Lifestyle', limit: 2500, taxYear: 2026 },
      }),
      makeOp({
        id: 'op-relief-2',
        entity: 'taxReliefCategory',
        type: 'add',
        targetId: 'relief-local-2',
        payload: { name: 'Childcare', limit: 3000, taxYear: 2026 },
      }),
    ]

    expect(applyOpsToList(base, ops, 'taxReliefCategory').map(item => item.name)).toEqual([
      'Medical',
      'Education',
      'Lifestyle',
      'Childcare',
    ])
  })

  it('keeps a tax relief category update in its existing API position', () => {
    const base: TestItem[] = [
      { id: 'medical', name: 'Medical' },
      { id: 'education', name: 'Education' },
    ]
    const ops = [makeOp({
      entity: 'taxReliefCategory',
      type: 'update',
      targetId: 'medical',
      payload: { name: 'Health', limit: 10_000, taxYear: 2026 },
    })]

    expect(applyOpsToList(base, ops, 'taxReliefCategory').map(item => item.name)).toEqual([
      'Health',
      'Education',
    ])
  })

  it.each(['taxReliefCategory', 'taxReliefSharedCap'] as const)('keeps edits to one %s in two tax years apart', entity => {
    const edit = (queue: QueuedOp[], type: 'update' | 'delete', taxYear: number, limit?: number) =>
      enqueue(queue, entity, type, 'medical', { name: 'Medical', taxYear, ...(limit ? { limit } : {}) })

    const queue = edit(edit(edit([], 'update', 2025, 8000), 'update', 2026, 10_000), 'update', 2026, 11_000)
    expect(queue.map(op => [op.payload?.taxYear, op.payload?.limit])).toEqual([[2025, 8000], [2026, 11_000]])

    const afterDelete = edit(queue, 'delete', 2026)
    expect(afterDelete.map(op => [op.type, op.payload?.taxYear])).toEqual([['update', 2025], ['delete', 2026]])
  })

  it('repositions an optimistic category update using the same shared order', () => {
    const base: TestItem[] = [
      { id: 'cat-a', name: 'Bills' },
      { id: 'cat-b', name: 'Food' },
    ]
    const ops = [makeOp({
      entity: 'category', type: 'update', targetId: 'cat-a', payload: { name: 'Transport' },
    })]

    expect(applyOpsToList(base, ops, 'category').map(item => item.name)).toEqual(['Food', 'Transport'])
  })
})

describe('applyOpsToList — income splits', () => {
  const incomeAllocations = {
    essentialsAlloc: 0.5,
    growthAlloc: 0.2,
    stabilityAlloc: 0.1,
    rewardsAlloc: 0.2,
  }
  const salary = { description: 'Salary', date: '2026-08-07', amount: 1000, ledgerCategory: 'Income' }

  it('projects the four bucket rows beside a queued salary', () => {
    const ops = [makeOp({ type: 'add', targetId: 'tx-1', payload: salary })]

    const result = applyOpsToList([] as TestItem[], ops, 'transaction', { incomeAllocations })

    expect(result.map(item => String(item.id))).toEqual([
      'tx-1',
      'tx-1-split-Essentials',
      'tx-1-split-Growth',
      'tx-1-split-Stability',
      'tx-1-split-Rewards',
    ])
    expect(result[1]).toMatchObject({ amount: 500, isPendingSync: true, pendingSyncOperationId: ops[0].id })
  })

  it('re-derives the bucket rows when the salary is edited, and drops them once it is not income', () => {
    const base = applyOpsToList(
      [] as TestItem[],
      [makeOp({ type: 'add', targetId: 'tx-1', payload: salary, isCompleted: true })],
      'transaction',
      { incomeAllocations },
    )

    const halved = applyOpsToList(
      base,
      [makeOp({ type: 'update', targetId: 'tx-1', payload: { ...salary, amount: 500 } })],
      'transaction',
      { incomeAllocations },
    )
    expect(halved.find(item => String(item.id) === 'tx-1-split-Essentials')).toMatchObject({ amount: 250 })

    const expense = applyOpsToList(
      base,
      [makeOp({ type: 'update', targetId: 'tx-1', payload: { ...salary, amount: -40, ledgerCategory: 'Essentials' } })],
      'transaction',
      { incomeAllocations },
    )
    expect(expense.map(item => String(item.id))).toEqual(['tx-1'])
  })

  it('leaves the salary alone when no allocations are known', () => {
    const ops = [makeOp({ type: 'add', targetId: 'tx-1', payload: salary })]

    expect(applyOpsToList([] as TestItem[], ops, 'transaction').map(item => String(item.id))).toEqual(['tx-1'])
  })
})

describe('applyOpsToList', () => {
  describe('account reconciliation rows in a selected cycle', () => {
    const reconcileOp = (isCompleted = false) => makeOp({
      entity: 'ledgerAccountReconcile',
      type: 'add',
      targetId: 'reconcile-1',
      createdAt: Date.parse('2026-08-20T04:00:00.000Z'),
      isCompleted,
      payload: {
        reconciliation: {
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: [{ id: 'acc-1', name: 'Everyday', expectedCurrent: 100, target: 125 }],
        },
      },
    })

    it('leaves the selected-cycle list unchanged before reconciliation is queued', () => {
      const base: TestItem[] = [{ id: 'march-row', date: '2026-03-12', name: 'Groceries' }]

      expect(applyOpsToList(base, [], 'transaction', {
        transactionDateRange: { start: '2026-03-01', end: '2026-03-31' },
      })).toEqual(base)
    })

    it('does not inject a syncing today-dated reconciliation into a past-cycle list', () => {
      const result = applyOpsToList([] as TestItem[], [reconcileOp()], 'transaction', {
        transactionDateRange: { start: '2026-03-01', end: '2026-03-31' },
      })

      expect(result).toEqual([])
    })

    it('does not inject a recently completed today-dated reconciliation into a past-cycle list', () => {
      const result = applyOpsToList([] as TestItem[], [reconcileOp(true)], 'transaction', {
        transactionDateRange: { start: '2026-03-01', end: '2026-03-31' },
      })

      expect(result).toEqual([])
    })

    it('keeps the legacy projection when no visible-cycle range is supplied', () => {
      const result = applyOpsToList([] as TestItem[], [reconcileOp()], 'transaction')

      expect(result).toHaveLength(1)
      expect(result[0]).toMatchObject({ date: '2026-08-20', isPendingSync: true })
    })
  })

  it('releases excess earmark immediately when an update lowers the target', () => {
    const base = [{ id: 7, targetAmount: 1_000, earmarkedAmount: 800, cycleFundedAmount: 500 }]
    const ops = [makeOp({
      entity: 'savingsGoal', type: 'update', targetId: '7', payload: { targetAmount: 600 },
    })]

    expect(applyOpsToList(base, ops, 'savingsGoal')[0]).toMatchObject({
      targetAmount: 600,
      earmarkedAmount: 600,
      cycleFundedAmount: 300,
      isPendingSync: true,
    })
  })

  // The server keeps the commitment's own earmark whatever an edit carries, so an Undo snapshot
  // from before the money was released must not show it back in place until the refresh.
  it('leaves the earmark and cycle tally alone when an update carries older ones', () => {
    const base = [{ id: 7, targetAmount: 600, earmarkedAmount: 600, cycleFundedAmount: 300, cycleFundedKey: '2026-08' }]
    const ops = [makeOp({
      entity: 'savingsGoal', type: 'update', targetId: '7',
      payload: { targetAmount: 1_000, earmarkedAmount: 800, cycleFundedAmount: 500, cycleFundedKey: '2026-07' },
    })]

    expect(applyOpsToList(base, ops, 'savingsGoal')[0]).toMatchObject({
      targetAmount: 1_000,
      earmarkedAmount: 600,
      cycleFundedAmount: 300,
      cycleFundedKey: '2026-08',
    })
  })

  it('prepends a new item for an add op and marks it pending while uncompleted', () => {
    const base: TestItem[] = []
    const ops = [makeOp({ type: 'add', targetId: 'local-1', payload: { name: 'New tx' } })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ id: 'local-1', name: 'New tx', isPendingSync: true })
  })

  it('gives an optimistic transaction its actual UTC queue timestamp', () => {
    const createdAt = Date.parse('2026-07-11T05:06:07.890Z')
    const ops = [makeOp({
      type: 'add',
      targetId: 'local-1',
      createdAt,
      payload: { name: 'Backdated tx', date: '2026-06-10' }
    })]

    const result = applyOpsToList([] as TestItem[], ops, 'transaction')

    expect(result[0].postedAt).toBe('2026-07-11T05:06:07.890Z')
  })

  it('preserves an explicitly supplied transaction timestamp', () => {
    const ops = [makeOp({
      type: 'add',
      targetId: 'local-1',
      createdAt: Date.parse('2026-07-11T05:06:07.890Z'),
      payload: { name: 'Timestamped tx', date: '2026-06-10', postedAt: '2026-06-10T01:02:03.000Z' }
    })]

    const result = applyOpsToList([] as TestItem[], ops, 'transaction')

    expect(result[0].postedAt).toBe('2026-06-10T01:02:03.000Z')
  })

  it('does not mark an add as pending once the op is flagged completed', () => {
    const ops = [makeOp({ type: 'add', targetId: 'local-1', payload: { name: 'New tx' }, isCompleted: true })]
    const result = applyOpsToList([] as TestItem[], ops, 'transaction')
    expect(result[0].isPendingSync).toBe(false)
  })

  it('replaces an existing item in place when an add op targets an id already in the list', () => {
    const base: TestItem[] = [{ id: '1', name: 'Old' }]
    const ops = [makeOp({ type: 'add', targetId: '1', payload: { name: 'Replaced' } })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Replaced')
  })

  it('merges an update payload into the matching item', () => {
    const base: TestItem[] = [{ id: '1', name: 'Old' }]
    const ops = [makeOp({ type: 'update', targetId: '1', payload: { name: 'Updated' } })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result[0]).toMatchObject({ name: 'Updated', isPendingSync: true })
  })

  it('is a no-op for an update against an id not present in the list', () => {
    const base: TestItem[] = [{ id: '1', name: 'Old' }]
    const ops = [makeOp({ type: 'update', targetId: 'missing', payload: { name: 'Updated' } })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result).toEqual(base)
  })

  it('marks the exact-id match as pending delete', () => {
    const base: TestItem[] = [{ id: '1', name: 'A' }, { id: '2', name: 'B' }]
    const ops = [makeOp({ type: 'delete', targetId: '1' })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result.find(i => i.id === '1')).toMatchObject({ isPendingDelete: true, isPendingSync: true })
    expect(result.find(i => i.id === '2')?.isPendingDelete).toBeFalsy()
  })

  it('cascades a delete to split-transaction rows sharing the parent id', () => {
    const base: TestItem[] = [
      { id: 'tx1', name: 'Parent' },
      { id: 'tx1-split-0', name: 'Split A' },
      { id: 'tx1-split-1', name: 'Split B' },
      { id: 'tx2', name: 'Unrelated' },
    ]
    const ops = [makeOp({ type: 'delete', targetId: 'tx1' })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result.filter(i => i.isPendingDelete).map(i => i.id)).toEqual(['tx1', 'tx1-split-0', 'tx1-split-1'])
  })

  it('flips active to the absolute payload state for a toggle op', () => {
    const base: TestItem[] = [{ id: '1', name: 'Sub', active: true }]
    const ops = [makeOp({ entity: 'recurringPayment', type: 'toggle', targetId: '1', payload: { active: false } })]
    const result = applyOpsToList(base, ops, 'recurringPayment')
    expect(result[0].active).toBe(false)
  })

  it('falls back to relatively flipping active when a toggle op has no payload', () => {
    const base: TestItem[] = [{ id: '1', name: 'Sub', active: true }]
    const ops = [makeOp({ entity: 'recurringPayment', type: 'toggle', targetId: '1', payload: undefined })]
    const result = applyOpsToList(base, ops, 'recurringPayment')
    expect(result[0].active).toBe(false)
  })

  it('marks an item purchased for a purchase op', () => {
    const base: TestItem[] = [
      { id: '1', name: 'Item', isActive: true, createdAt: '2026-01-01T00:00:00.000Z' },
      { id: '2', name: 'Next', isActive: false, createdAt: '2026-02-01T00:00:00.000Z' },
    ]
    const ops = [makeOp({ entity: 'wishlistItem', type: 'purchase', targetId: '1', payload: { postedAt: '2026-03-01T00:00:00.000Z', purchaseTransactionId: 'tx-1' } })]
    const result = applyOpsToList(base, ops, 'wishlistItem')
    expect(result.find(item => item.id === '1')).toMatchObject({ isPurchased: true, isActive: false, purchasedAt: '2026-03-01T00:00:00.000Z', purchaseTransactionId: 'tx-1' })
    expect(result.find(item => item.id === '2')).toMatchObject({ isActive: true })
  })

  // The projected claim row is a Rewards bucket leg, so it has to name the same account
  // WishlistService writes. Without it the projected account balance under-counts until the
  // post-sync refresh lands and then jumps, and the accounts drift detector reports a
  // genuine-looking mismatch for the whole window.
  it('projects the claim transaction into the account the claim named', () => {
    const ops = [makeOp({
      entity: 'wishlistItem',
      type: 'purchase',
      targetId: '1',
      payload: {
        name: 'Headphones',
        price: 120,
        date: '2026-03-01',
        postedAt: '2026-03-01T00:00:00.000Z',
        purchaseTransactionId: 'tx-1',
        accountId: 'rew-1',
      },
    })]
    const result = applyOpsToList([] as TestItem[], ops, 'transaction')
    expect(result[0]).toMatchObject({
      description: 'Purchased: Headphones (Wish List)',
      ledgerCategory: 'Rewards',
      amount: -120,
      accountId: 'rew-1',
    })
  })

  it('marks a purchased item unpurchased for an unpurchase op', () => {
    const base: TestItem[] = [{ id: '1', name: 'Item', isPurchased: true, purchasedAt: '2026-01-01', purchaseTransactionId: 'tx-1' }]
    const ops = [makeOp({ entity: 'wishlistItem', type: 'unpurchase', targetId: '1' })]
    const result = applyOpsToList(base, ops, 'wishlistItem')
    expect(result[0]).toMatchObject({ isPurchased: false, purchaseTransactionId: null, isPendingSync: true })
    expect(result[0].purchasedAt).toBeUndefined()
  })

  it('reactivates an unpurchased item only when no other active item exists', () => {
    const base: TestItem[] = [
      { id: '1', name: 'Item', isPurchased: true, isActive: false },
      { id: '2', name: 'Other', isPurchased: false, isActive: false },
    ]
    const result = applyOpsToList(base, [makeOp({ entity: 'wishlistItem', type: 'unpurchase', targetId: '1' })], 'wishlistItem')
    expect(result.find(item => item.id === '1')).toMatchObject({ isPurchased: false, isActive: true })
  })

  it('projects a pending ledger transaction for a wishlist purchase op', () => {
    const ops = [makeOp({
      entity: 'wishlistItem',
      type: 'purchase',
      targetId: '1',
      payload: { name: 'Headphones', price: 99, date: '2026-07-09', postedAt: '2026-07-09T03:00:00.000Z' }
    })]
    const result = applyOpsToList([] as TestItem[], ops, 'transaction')
    expect(result[0]).toMatchObject({
      id: 'wishlist-purchase-1',
      date: '2026-07-09',
      postedAt: '2026-07-09T03:00:00.000Z',
      description: 'Purchased: Headphones (Wish List)',
      category: 'Other',
      ledgerCategory: 'Rewards',
      amount: -99,
      wishlistItemId: 1,
      isPendingSync: true
    })
  })

  it('marks a purchased wishlist ledger transaction pending delete for an unpurchase op', () => {
    const base: TestItem[] = [{ id: 'tx-1', name: 'Headphones', description: 'Purchased: Headphones (Wish List)' }]
    const ops = [makeOp({ entity: 'wishlistItem', type: 'unpurchase', targetId: '1', payload: { purchaseTransactionId: 'tx-1' } })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result[0]).toMatchObject({ isPendingDelete: true, isPendingSync: true })
  })

  it('marks a purchased wishlist ledger transaction pending delete for a wishlist delete op', () => {
    // Undo-add (delete) of a purchased item must cascade to its linked ledger row in the
    // optimistic projection -- keyed off wishlistItemId, not the op targetId -- so the
    // transaction disappears immediately rather than lingering until the next refresh.
    const base: TestItem[] = [
      { id: 'tx-guid', name: 'Headphones', description: 'Purchased: Headphones (Wish List)', wishlistItemId: 5 },
      { id: 'tx-other', name: 'Groceries' },
    ]
    const ops = [makeOp({ entity: 'wishlistItem', type: 'delete', targetId: '5' })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result[0]).toMatchObject({ id: 'tx-guid', isPendingDelete: true, isPendingSync: true })
    expect(result[1]).toMatchObject({ id: 'tx-other' })
    expect(result[1].isPendingDelete).toBeUndefined()
  })

  it('keeps historical ledger rows unchanged when deleting a recurring payment', () => {
    const base: TestItem[] = [
      { id: 'tx-1', name: 'Netflix', description: 'Netflix Payment', recurringPaymentId: 'rec-1' },
      { id: 'tx-2', name: 'Groceries' },
    ]
    const ops = [makeOp({ entity: 'recurringPayment', type: 'delete', targetId: 'rec-1' })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result[0]).toEqual(base[0])
    expect(result[1]).toMatchObject({ id: 'tx-2' })
    expect(result[1].isPendingDelete).toBeUndefined()
  })

  it('unmarks the linked wishlist item when its purchase transaction is deleted', () => {
    const base: TestItem[] = [{
      id: 5,
      name: 'Headphones',
      isPurchased: true,
      purchaseTransactionId: 'tx-guid',
    }]
    const ops = [makeOp({
      entity: 'transaction',
      type: 'delete',
      targetId: 'tx-guid',
      payload: { undoSnapshot: { id: 'tx-guid', wishlistItemId: 5 } },
    })]

    expect(applyOpsToList(base, ops, 'wishlistItem')[0]).toMatchObject({
      id: 5,
      isPurchased: false,
      purchaseTransactionId: null,
      isPendingSync: true,
    })
  })

  it('relinks the wishlist item when a deleted purchase transaction is restored', () => {
    const base: TestItem[] = [{ id: 5, name: 'Headphones', isPurchased: false }]
    const ops = [makeOp({
      entity: 'transaction',
      type: 'add',
      targetId: 'tx-guid',
      payload: { wishlistItemId: 5, date: '2026-08-01' },
      isUndo: true,
    })]

    expect(applyOpsToList(base, ops, 'wishlistItem')[0]).toMatchObject({
      id: 5,
      isPurchased: true,
      purchaseTransactionId: 'tx-guid',
      purchasedAt: '2026-08-01',
      isPendingSync: true,
    })
  })

  it('moves category-dependent ledger rows optimistically during a category replacement', () => {
    const base: TestItem[] = [
      { id: 'tx-1', name: 'Old category row', category: 'Eating out' },
      { id: 'tx-2', name: 'Unrelated', category: 'Transport' },
    ]
    const ops = [makeOp({
      entity: 'category',
      type: 'delete',
      targetId: 'cat-1',
      payload: {
        name: 'Eating out',
        replacementCategoryId: 'cat-2',
        replacementCategoryName: 'Food',
      },
    })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result[0]).toMatchObject({ category: 'Food', isPendingSync: true })
    expect(result[1]).toMatchObject({ category: 'Transport' })
  })

  it('projects a pay-early ledger row and advances its recurring payment', () => {
    const payment = [{ id: 'rp-1', name: 'Streaming', nextDueDate: '2026-08-01', category: 'Bills' }]
    const optimisticTransaction = {
      id: 'pending-pay-early', date: '2026-08-02', postedAt: '2026-08-02T00:00:00.000Z',
      description: 'Streaming', category: 'Bills', ledgerCategory: 'Needs', amount: -50,
      recurringPaymentId: 'rp-1', recurringOccurrenceDate: '2026-08-01',
    }
    const op = makeOp({
      entity: 'recurringPayment', type: 'payEarly', targetId: 'rp-1',
      payload: { occurrenceDate: '2026-08-01', optimisticTransaction },
    })

    const recurring = applyOpsToList(payment, [op], 'recurringPayment')
    const transactions = applyOpsToList([], [op], 'transaction')
    expect(recurring[0]).toMatchObject({ isPendingSync: true, pendingSyncOperationId: 'op-1' })
    expect(transactions[0]).toMatchObject({ id: 'pending-pay-early', amount: -50, isPendingSync: true })

    const completed = applyOpsToList(payment, [{
      ...op,
      isCompleted: true,
      payload: {
        ...op.payload,
        resultTransaction: { ...optimisticTransaction, id: 'tx-server' },
        nextOccurrenceDate: '2026-09-01',
        settledOccurrenceDate: '2026-08-01',
      },
    }], 'recurringPayment')
    expect(completed[0]).toMatchObject({ nextDueDate: '2026-09-01', isPendingSync: false })
  })

  it('restores a recurring card before a settlement transaction deletion resolves', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-01T04:00:00.000Z'))
    try {
      const payment = [{ id: 'rp-1', name: 'Streaming', nextDueDate: '2026-09-01' }]
      const deleteOp = makeOp({
        entity: 'transaction',
        type: 'delete',
        targetId: 'tx-settlement',
        payload: {
          undoSnapshot: {
            id: 'tx-settlement',
            recurringPaymentId: 'rp-1',
            recurringOccurrenceDate: '2026-08-01',
          },
        },
      })

      expect(applyOpsToList(payment, [deleteOp], 'recurringPayment')[0]).toMatchObject({
        nextDueDate: '2026-08-01',
        isPendingSync: true,
        pendingSyncOperationId: deleteOp.id,
      })

      const pastDeleteOp = makeOp({
        entity: 'transaction',
        type: 'delete',
        targetId: 'tx-past-settlement',
        payload: {
          undoSnapshot: {
            id: 'tx-past-settlement',
            recurringPaymentId: 'rp-1',
            recurringOccurrenceDate: '2026-07-01',
          },
        },
      })

      expect(applyOpsToList(payment, [pastDeleteOp], 'recurringPayment')[0]).toMatchObject({
        nextDueDate: '2026-09-01',
        isPendingSync: true,
        pendingSyncOperationId: pastDeleteOp.id,
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('stamps queued investment records with the ordering timestamp before dispatch', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-08-09T12:34:56.000Z'))
    try {
      const [operation] = enqueue([], 'investmentCashFlow', 'add', 'cash-1', {
        name: 'Withdrawal', type: 'Withdrawal', amount: -25,
      })
      expect(operation.payload?.createdAt).toBe('2026-08-09T12:34:56.000Z')
    } finally {
      now.mockRestore()
    }
  })

  it('deduplicates and projects an occurrence settlement as one offline mutation', () => {
    const payload = {
      recurringPaymentId: 'rp-1', occurrenceDate: '2026-08-10', status: 'Paid',
      optimisticNextOccurrenceDate: '2026-09-10',
      optimisticTransaction: {
        id: 'tx-local', date: '2026-08-05', amount: -50, description: 'Internet',
        category: 'Bills', ledgerCategory: 'Essentials', recurringPaymentId: 'rp-1',
        recurringOccurrenceDate: '2026-08-10',
      },
    }
    const queued = enqueue([], 'recurringOccurrence', 'settle', 'occ-rp-1-20260810', payload)
    expect(enqueue(queued, 'recurringOccurrence', 'settle', 'occ-rp-1-20260810', payload)).toHaveLength(1)

    // Equal instalments are distinct when they have different transaction ids.
    const partA = enqueue([], 'recurringOccurrence', 'settle', 'occ-rp-1-20260810', { ...payload, amount: 20 })
    const second = { ...payload, amount: 20, optimisticTransaction: { ...payload.optimisticTransaction, id: 'tx-second' } }
    const partB = enqueue(partA, 'recurringOccurrence', 'settle', 'occ-rp-1-20260810', second)
    expect(partB).toHaveLength(2)
    expect(enqueue(partB, 'recurringOccurrence', 'settle', 'occ-rp-1-20260810', second)).toHaveLength(2)

    const recurring = applyOpsToList([{ id: 'rp-1', nextDueDate: '2026-08-10' }], queued, 'recurringPayment')
    const transactions = applyOpsToList([], queued, 'transaction')
    expect(recurring[0]).toMatchObject({ nextDueDate: '2026-09-10', isPendingSync: true })
    expect(transactions[0]).toMatchObject({ id: 'tx-local', amount: -50, isPendingSync: true })
  })

  it('keeps the next due date while a queued part payment leaves the occurrence open', () => {
    const queued = enqueue([], 'recurringOccurrence', 'settle', 'occ-rp-1-20260810', {
      recurringPaymentId: 'rp-1', occurrenceDate: '2026-08-10', status: 'Paid', amount: 20,
      optimisticTransaction: {
        id: 'tx-part', date: '2026-08-05', amount: -20, description: 'Internet',
        category: 'Bills', ledgerCategory: 'Essentials', recurringPaymentId: 'rp-1',
        recurringOccurrenceDate: '2026-08-10',
      },
    })

    const recurring = applyOpsToList([{ id: 'rp-1', nextDueDate: '2026-08-10' }], queued, 'recurringPayment')

    expect(recurring[0]).toMatchObject({ nextDueDate: '2026-08-10', isPendingSync: true })
  })

  it('projects category cleanup across categories and dependent records', () => {
    const op = makeOp({
      entity: 'category', type: 'cleanup', targetId: 'cleanup-1',
      payload: { actions: [{ type: 'merge', categories: ['Old'], targetCategory: 'New' }] },
    })
    const categories = applyOpsToList([{ id: 'old-id', name: 'Old' }, { id: 'new-id', name: 'New' }], [op], 'category')
    const transactions = applyOpsToList([{ id: 'tx-1', name: 'Lunch', category: 'Old' }], [op], 'transaction')
    expect(categories.find(category => category.name === 'Old')).toMatchObject({
      isPendingDelete: true,
      isPendingSync: true,
    })
    expect(transactions[0]).toMatchObject({ category: 'New', isPendingSync: true })
  })

  it('restores an investment activity snapshot as a pending row for an immediate undo', () => {
    const result = applyOpsToList([], [makeOp({
      entity: 'investmentActivity',
      type: 'restore',
      targetId: 'activity-1',
      payload: {
        transactions: [{ id: 'activity-1', type: 'Buy', tradeDate: '2026-08-01' }],
      },
    })], 'investmentActivity')
    expect(result[0]).toMatchObject({ id: 'activity-1', tradeDate: '2026-08-01', isPendingSync: true })
  })

  it('restores an investment cash movement snapshot as a pending row for an immediate undo', () => {
    const result = applyOpsToList([], [makeOp({
      entity: 'investmentCashFlow',
      type: 'restore',
      targetId: 'cash-1',
      payload: { id: 'cash-1', type: 'Deposit', amount: 100, date: '2026-08-01' },
    })], 'investmentCashFlow')
    expect(result[0]).toMatchObject({ id: 'cash-1', amount: 100, isPendingSync: true })
  })

  it('ignores ops for a different entity', () => {
    const base: TestItem[] = [{ id: '1', name: 'A' }]
    const ops = [makeOp({ type: 'update', targetId: '1', payload: { name: 'Should not apply' }, entity: 'wishlistItem' })]
    const result = applyOpsToList(base, ops, 'transaction')
    expect(result).toEqual(base)
  })

  it('reverts to the base list once its op is removed from the queue (rollback)', () => {
    const base: TestItem[] = [{ id: '1', name: 'Old' }]
    const op = makeOp({ type: 'update', targetId: '1', payload: { name: 'Optimistic' } })
    const withOp = applyOpsToList(base, [op], 'transaction')
    expect(withOp[0].name).toBe('Optimistic')

    // Simulates a failed dispatch being rolled back by dropping the op from the queue.
    const afterRollback = applyOpsToList(base, [], 'transaction')
    expect(afterRollback).toEqual(base)
  })
})

describe('enqueue', () => {
  it('collapses a delete against an unsent add into no-op (cascade removes all ops for that target)', () => {
    const queue = [makeOp({ id: 'op-add', type: 'add', targetId: 'local-1', payload: { name: 'Draft' } })]
    const next = enqueue(queue, 'transaction', 'delete', 'local-1')
    expect(next).toEqual([])
  })

  it('keeps independent unsent transactions when removing an unsent recurring payment', () => {
    const queue = [
      makeOp({ id: 'op-rec-add', entity: 'recurringPayment', type: 'add', targetId: 'rec-1', payload: { name: 'Netflix' } }),
      makeOp({ id: 'op-tx-add', entity: 'transaction', type: 'add', targetId: 'tx-1', payload: { name: 'Netflix Payment', recurringPaymentId: 'rec-1' } }),
    ]
    const next = enqueue(queue, 'recurringPayment', 'delete', 'rec-1')
    expect(next).toEqual([queue[1]])
  })

  it('does not collapse a delete against an add that is currently in flight', () => {
    const addOp = makeOp({ id: 'op-add', type: 'add', targetId: 'local-1', payload: { name: 'Draft' } })
    const next = enqueue([addOp], 'transaction', 'delete', 'local-1', undefined, false, new Set(['op-add']))
    expect(next.some(op => op.type === 'delete')).toBe(true)
    expect(next.some(op => op.type === 'add')).toBe(true)
  })

  it('drops queued update/toggle ops and appends delete when deleting an existing entity', () => {
    const updateOp = makeOp({ id: 'op-update', type: 'update', targetId: '1', payload: { name: 'X' } })
    const next = enqueue([updateOp], 'transaction', 'delete', '1')
    expect(next).toHaveLength(1)
    expect(next[0].type).toBe('delete')
  })

  it('collapses a duplicate delete for an already-queued target', () => {
    const deleteOp = makeOp({ id: 'op-delete', type: 'delete', targetId: '1' })
    const next = enqueue([deleteOp], 'transaction', 'delete', '1')
    expect(next).toEqual([deleteOp])
  })

  it('merges an update into an unsent add payload instead of queueing a separate update', () => {
    const addOp = makeOp({ id: 'op-add', type: 'add', targetId: 'local-1', payload: { name: 'Draft', amount: 1 } })
    const next = enqueue([addOp], 'transaction', 'update', 'local-1', { amount: 2 })
    expect(next).toHaveLength(1)
    expect(next[0].type).toBe('add')
    expect(next[0].payload).toMatchObject({ name: 'Draft', amount: 2 })
  })

  it('replaces an existing queued update rather than stacking duplicates', () => {
    const updateOp = makeOp({ id: 'op-update', type: 'update', targetId: '1', payload: { name: 'First' } })
    const next = enqueue([updateOp], 'transaction', 'update', '1', { name: 'Second' })
    expect(next).toHaveLength(1)
    expect(next[0].payload).toMatchObject({ name: 'Second' })
  })

  it('cancels a not-yet-synced delete when the same target is re-added', () => {
    const deleteOp = makeOp({ id: 'op-delete', type: 'delete', targetId: '1' })
    const next = enqueue([deleteOp], 'transaction', 'add', '1', { name: 'Restored' })
    expect(next.some(op => op.type === 'delete')).toBe(false)
  })

  it('drops any update/toggle/purchase queued against a target that already has a pending delete', () => {
    const deleteOp = makeOp({ id: 'op-delete', type: 'delete', targetId: '1' })
    const next = enqueue([deleteOp], 'transaction', 'update', '1', { name: 'Too late' })
    expect(next).toEqual([deleteOp])
  })

  it('collapses duplicate purchase ops for the same target', () => {
    const purchaseOp = makeOp({ id: 'op-purchase', entity: 'wishlistItem', type: 'purchase', targetId: '1' })
    const next = enqueue([purchaseOp], 'wishlistItem', 'purchase', '1')
    expect(next).toEqual([purchaseOp])
  })

  it('cancels a not-yet-synced purchase when unpurchase is queued for the same target', () => {
    const purchaseOp = makeOp({ id: 'op-purchase', entity: 'wishlistItem', type: 'purchase', targetId: '1' })
    const next = enqueue([purchaseOp], 'wishlistItem', 'unpurchase', '1')
    expect(next).toEqual([])
  })

  it('queues unpurchase after an in-flight purchase so undo can reverse a synced purchase', () => {
    const purchaseOp = makeOp({ id: 'op-purchase', entity: 'wishlistItem', type: 'purchase', targetId: '1' })
    const next = enqueue([purchaseOp], 'wishlistItem', 'unpurchase', '1', undefined, true, new Set(['op-purchase']))
    expect(next).toHaveLength(2)
    expect(next[1]).toMatchObject({ entity: 'wishlistItem', type: 'unpurchase', targetId: '1', isUndo: true })
  })
})

describe('undoing a skipped bill', () => {
  const marker = (id: string) => ({ id, amount: 0, ledgerCategory: 'Discarded', recurringPaymentId: 'rec-1', recurringOccurrenceDate: '2026-09-15' })
  const skip = (queue: QueuedOp[], id: string) => enqueue(queue, 'recurringOccurrence', 'settle', 'rec-1:2026-09-15', {
    recurringPaymentId: 'rec-1', occurrenceDate: '2026-09-15', status: 'Discarded', optimisticTransaction: marker(id),
  })
  const undo = (queue: QueuedOp[], id: string, inFlight?: ReadonlySet<string>) =>
    enqueue(queue, 'transaction', 'delete', id, { name: 'Gym', undoSnapshot: marker(id) }, true, inFlight)
  const kinds = (queue: QueuedOp[]) => queue.map(op => `${op.entity}:${op.type}:${op.targetId}`)

  it('sends neither when the skip has not left the device', () => {
    const other = makeOp({ id: 'other', entity: 'recurringOccurrence', type: 'settle', targetId: 'rec-2:2026-09-15', payload: { status: 'Discarded' } })
    expect(undo(skip([other], 'skip-1'), 'skip-1')).toEqual([other])
  })

  it('goes out after a skip that may have reached the server', () => {
    const queued = skip([], 'skip-1')
    const both = ['recurringOccurrence:settle:rec-1:2026-09-15', 'transaction:delete:skip-1']
    expect(kinds(undo(queued.map(op => ({ ...op, wasSent: true })), 'skip-1'))).toEqual(both)
    expect(kinds(undo(queued, 'skip-1', new Set([queued[0].id])))).toEqual(both)
  })

  it('lets the same bill be skipped again while the undo is still waiting', () => {
    const undone = undo(skip([], 'skip-1').map(op => ({ ...op, wasSent: true })), 'skip-1')
    const again = skip(undone, 'skip-2')
    expect(again).toHaveLength(3)
    // A second press is still only one skip.
    expect(skip(again, 'skip-3')).toHaveLength(3)
  })

  it('says the bill is back, not that a transaction was deleted', () => {
    const [op] = undo([], 'skip-1')
    expect(getSyncSuccessToast(op)).toMatchObject({ title: 'Skip undone', message: '"Gym" is back in Bills to review.' })
  })
})

describe('a bill with payments waiting beside it', () => {
  const add = makeOp({ id: 'add', entity: 'recurringPayment', type: 'add', targetId: 'rec-1', payload: { name: 'Rent', dueDate: 15, active: true } })
  const update = makeOp({ id: 'update', entity: 'recurringPayment', type: 'update', targetId: 'rec-1', payload: { dueDate: 20, active: true } })
  const settle = (overrides: Partial<QueuedOp> = {}) => makeOp({
    id: 'settle', entity: 'recurringOccurrence', type: 'settle', targetId: 'rec-1:2026-09-15',
    payload: { recurringPaymentId: 'rec-1', occurrenceDate: '2026-09-15', status: 'Paid' }, ...overrides,
  })
  const kinds = (queue: QueuedOp[]) => queue.map(op => `${op.entity}:${op.type}`)

  it('still sends an unsent bill that was paid, then deletes it, so the payment reaches the Ledger', () => {
    const next = enqueue([add, settle()], 'recurringPayment', 'delete', 'rec-1')
    expect(kinds(next)).toEqual(['recurringPayment:add', 'recurringOccurrence:settle', 'recurringPayment:delete'])
  })

  it('drops an unsent bill along with a skipped occurrence of it, which moved no money', () => {
    const skipped = settle({ payload: { recurringPaymentId: 'rec-1', status: 'Discarded' } })
    const other = settle({ id: 'other', payload: { recurringPaymentId: 'rec-2', status: 'Discarded' } })
    expect(enqueue([add, skipped, other], 'recurringPayment', 'delete', 'rec-1')).toEqual([other])
  })

  it('leaves a new due date after the payment made on the old one', () => {
    const onUnsent = enqueue([add, settle()], 'recurringPayment', 'update', 'rec-1', { dueDate: 20 })
    expect(kinds(onUnsent)).toEqual(['recurringPayment:add', 'recurringOccurrence:settle', 'recurringPayment:update'])
    expect(onUnsent[0].payload).toMatchObject({ dueDate: 15 })

    const onEdited = enqueue([update, settle()], 'recurringPayment', 'update', 'rec-1', { dueDate: 25 })
    expect(onEdited.map(op => op.payload?.dueDate)).toEqual([20, undefined, 25])
    // Nothing was paid since that last edit, so the next one joins it.
    expect(enqueue(onEdited, 'recurringPayment', 'update', 'rec-1', { dueDate: 28 }).map(op => op.payload?.dueDate)).toEqual([20, undefined, 28])
  })

  it('keeps the edit a payment was made on when the bill is then deleted', () => {
    const next = enqueue([update, settle()], 'recurringPayment', 'delete', 'rec-1')
    expect(kinds(next)).toEqual(['recurringPayment:update', 'recurringOccurrence:settle', 'recurringPayment:delete'])
  })

  it('resumes a bill that was edited while it was paused', () => {
    let queue = enqueue([], 'recurringPayment', 'toggle', 'rec-1', { active: false, undoSnapshot: { id: 'rec-1', active: true } })
    queue = enqueue(queue, 'recurringPayment', 'update', 'rec-1', { name: 'New name', active: false })
    queue = enqueue(queue, 'recurringPayment', 'toggle', 'rec-1', { active: true, undoSnapshot: { id: 'rec-1', active: false } })

    expect(queue.map(op => op.payload?.active)).toEqual([false, true])
    expect(queue[1].payload).toMatchObject({ undoSnapshot: { active: true } })
  })

  it('pauses an unsent bill in place, and after an edit that had to wait behind a payment', () => {
    const paused = enqueue([add], 'recurringPayment', 'toggle', 'rec-1', { active: false, nextDueDate: null })
    expect(paused).toHaveLength(1)
    expect(paused[0].payload).toMatchObject({ active: false, nextDueDate: null })

    const next = enqueue([add, settle(), update], 'recurringPayment', 'toggle', 'rec-1', { active: false })
    expect(kinds(next).at(-1)).toBe('recurringPayment:toggle')
  })
})

describe('undoSnapshot survives queue collapse', () => {
  const first = { id: 'tx-1', description: 'Original', amount: -10 }
  const second = { id: 'tx-1', description: 'Second', amount: -20 }

  it('keeps the pre-change snapshot when repeated offline edits merge', () => {
    let queue = enqueue([], 'transaction', 'update', 'tx-1', { description: 'Second', undoSnapshot: first })
    queue = enqueue(queue, 'transaction', 'update', 'tx-1', { description: 'Third', undoSnapshot: second })

    expect(queue).toHaveLength(1)
    // Undo has to return to the state before the *first* edit, not to the intermediate one.
    expect(queue[0].payload).toMatchObject({ description: 'Third', undoSnapshot: { description: 'Original' } })
  })

  it('keeps the pre-change snapshot when repeated toggles merge', () => {
    let queue = enqueue([], 'recurringPayment', 'toggle', 'rp-1', { active: false, undoSnapshot: { id: 'rp-1', active: true } })
    queue = enqueue(queue, 'recurringPayment', 'toggle', 'rp-1', { active: true, undoSnapshot: { id: 'rp-1', active: false } })

    expect(queue).toHaveLength(1)
    expect(queue[0].payload).toMatchObject({ active: true, undoSnapshot: { active: true } })
  })

  it('drops the snapshot when an edit merges into an unsent add', () => {
    let queue = enqueue([], 'recurringPayment', 'add', 'rp-1', { name: 'Rent', amount: 1200 })
    queue = enqueue(queue, 'recurringPayment', 'update', 'rp-1', { amount: 1300, undoSnapshot: { id: 'rp-1', amount: 1200 } })

    expect(queue).toHaveLength(1)
    expect(queue[0].type).toBe('add')
    // An unsent add has no before-state, and the create body must not carry a nested record copy
    // whose money fields would go out unobfuscated beside the obfuscated top-level ones.
    expect(queue[0].payload).not.toHaveProperty('undoSnapshot')
    expect(queue[0].payload).toMatchObject({ amount: 1300 })
  })

  it('strips optimistic markers off a persisted snapshot at enqueue', () => {
    const queue = enqueue([], 'transaction', 'update', 'tx-1', {
      description: 'Edited',
      undoSnapshot: { id: 'tx-1', description: 'Original', isPendingSync: true, pendingSyncOperationId: 'op-9' },
    })

    // A snapshot is a server state; restoring one must not send projection flags back to the API.
    expect(queue[0].payload?.undoSnapshot).toEqual({ id: 'tx-1', description: 'Original' })
  })
})

describe('queued salary split plan', () => {
  const plan = { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1 }
  const salary = (id: string, createdAt: number) => makeOp({
    id: `op-${id}`, entity: 'transaction', type: 'add', targetId: id, createdAt,
    payload: { id, date: '2026-08-01', description: 'Salary', category: 'Income', ledgerCategory: 'Income', amount: 1000 },
  })
  const settings = makeOp({
    id: 'op-settings', entity: 'settings', type: 'update', targetId: 'settings', createdAt: 2,
    payload: { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.05, rewardsAlloc: 0.2 },
  })

  // The queue drains in order: the salary queued first is split by the old plan on the server.
  it('splits each queued salary by the plan in force when it was queued', () => {
    const projected = applyOpsToList<TestItem>([], [salary('before', 1), settings, salary('after', 3)], 'transaction', {
      incomeAllocations: plan,
    })
    const stability = (id: string) => (projected.find(row => row.id === `${id}-split-Stability`) as { amount?: number } | undefined)?.amount
    expect(stability('before')).toBe(150)
    expect(stability('after')).toBe(50)
  })
})

describe('editing an earlier cycle salary', () => {
  const salary = { id: 'old', date: '2020-01-05', description: 'Salary', category: 'Income', ledgerCategory: 'Income', amount: 1000, stabilityRecoveryTopUpAmount: 0 }
  const children = [
    { id: 'old-split-Essentials', amount: 500 },
    { id: 'old-split-Growth', amount: 250 },
    { id: 'old-split-Stability', amount: 150 },
    { id: 'old-split-Rewards', amount: 100 },
  ].map(child => ({ ...child, date: salary.date, description: `[Split] Salary`, category: 'Transfer',
    ledgerCategory: `Transfer:Income->${child.id.slice('old-split-'.length)}` }))
  const renamed = makeOp({
    id: 'op-rename', entity: 'transaction', type: 'update', targetId: 'old', createdAt: 5,
    payload: { ...salary, description: 'January salary' },
  })
  // The allocation has since changed; the server keeps the rows it generated back then.
  const newPlan = { essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.05, rewardsAlloc: 0.2 }

  it('keeps the rows the server keeps and refreshes only their description', () => {
    const projected = applyOpsToList<TestItem>([salary, ...children] as TestItem[], [renamed], 'transaction', {
      incomeAllocations: newPlan, cycleDay: 28,
    }) as Array<TestItem & { amount?: number; description?: string }>
    const stability = projected.find(row => row.id === 'old-split-Stability')
    expect(stability?.amount).toBe(150)
    expect(stability?.description).toBe('[Split: Stability] January salary')
  })

  it('re-splits when the amount changes', () => {
    const projected = applyOpsToList<TestItem>([salary, ...children] as TestItem[], [
      makeOp({ ...renamed, payload: { ...salary, amount: 2000 } }),
    ], 'transaction', { incomeAllocations: newPlan, cycleDay: 28 }) as Array<TestItem & { amount?: number }>
    expect(projected.find(row => row.id === 'old-split-Stability')?.amount).toBe(100)
  })

  it('re-splits with the plan in force when the salary was posted, as the server does', () => {
    const history = [
      { effectiveAt: '1970-01-01T00:00:00.000Z', target: 0, essentialsAlloc: 0.2, growthAlloc: 0.3, stabilityAlloc: 0.3, rewardsAlloc: 0.2, stabilityOverflowRedirect: null },
      { effectiveAt: '2021-01-01T00:00:00.000Z', target: 0, ...newPlan, stabilityOverflowRedirect: null },
    ]
    const posted = { ...salary, postedAt: '2020-01-05T03:00:00.000Z' }
    const projected = applyOpsToList<TestItem>([posted, ...children] as TestItem[], [
      makeOp({ ...renamed, payload: { ...salary, amount: 2000 } }),
    ], 'transaction', { incomeAllocations: newPlan, incomePlanHistory: history, cycleDay: 28 }) as Array<TestItem & { amount?: number }>
    expect(['Essentials', 'Growth', 'Stability', 'Rewards'].map(bucket =>
      projected.find(row => row.id === `old-split-${bucket}`)?.amount)).toEqual([400, 600, 600, 400])
  })
})
