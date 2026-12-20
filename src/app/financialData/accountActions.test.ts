import { describe, expect, it, vi } from 'vitest'
import { enqueue, type QueuedOp } from '../../lib/outbox'
import type { Transaction } from '../../types'
import { createLedgerAccountActions } from './accountActions'

const payment: Omit<Transaction, 'id'> = {
  date: '2026-10-08',
  description: 'Pay Visa',
  category: 'Transfer',
  ledgerCategory: 'AccountMove',
  amount: 250,
  accountId: 'bank',
  counterAccountId: 'visa',
}
const rebate: Omit<Transaction, 'id'> = {
  date: '2026-10-08',
  description: 'Rebate on Visa',
  category: 'Cashback',
  ledgerCategory: 'Essentials',
  amount: 30,
  accountId: 'visa',
}

const setup = (revealed = true) => {
  let queue: QueuedOp[] = []
  const actions = createLedgerAccountActions({
    accounts: [],
    guardSensitive: () => revealed,
    enqueue,
    mutateQueue: update => { queue = update(queue) },
    snapshotForUndo: vi.fn(),
    setConfirmModalData: vi.fn(),
  })
  return { actions, queue: () => queue }
}

describe('handleSettleCard', () => {
  it('keeps a rebate dependent on its payment through sync failure and retry', () => {
    const { actions, queue } = setup()

    actions.handleSettleCard([payment, rebate])

    const ops = queue()
    expect(ops.map(op => [op.entity, op.type])).toEqual([['transaction', 'bulkAdd']])
    const rows = ops[0].payload?.transactions as Transaction[]
    expect(rows.map(row => row.description)).toEqual(['Pay Visa', 'Rebate on Visa'])
    expect(rows[0].id).not.toBe(rows[1].id)
    expect(Date.parse(rows[1].postedAt!)).toBeGreaterThan(Date.parse(rows[0].postedAt!))
  })

  it('keeps a payment without a rebate as an ordinary add', () => {
    const { actions, queue } = setup()
    actions.handleSettleCard([payment])
    expect(queue()).toMatchObject([{ entity: 'transaction', type: 'add', payload: payment }])
  })

  it('queues nothing while financial values are hidden', () => {
    const { actions, queue } = setup(false)

    actions.handleSettleCard([payment, rebate])

    expect(queue()).toEqual([])
  })
})

describe('handleReconcileAccounts', () => {
  it('sets undo expectedBucketTotal to the post-reconciliation total', () => {
    let queue: QueuedOp[] = []
    const actions = createLedgerAccountActions({
      accounts: [
        { id: 'main', name: 'RYT Reward', bucket: 'Rewards', kind: 'Bank', remaining: 1052.43, isArchived: false, createdAt: '', updatedAt: '' },
        { id: 'cash', name: 'Rewards cash', bucket: 'Rewards', kind: 'Cash', remaining: 100, isArchived: false, createdAt: '', updatedAt: '' },
      ],
      guardSensitive: () => true,
      enqueue,
      mutateQueue: update => { queue = update(queue) },
      snapshotForUndo: vi.fn(),
      setConfirmModalData: vi.fn(),
    })

    actions.handleReconcileAccounts({
      operationId: 'op-rewards-1',
      bucket: 'Rewards',
      expectedBucketTotal: 1152.43,
      expectedRewardsCommitted: 487.25,
      targets: [
        { id: 'main', name: 'RYT Reward', kind: 'Bank', isArchived: false, expectedCurrent: 1052.43, target: 687.25 },
        { id: 'cash', name: 'Rewards cash', kind: 'Cash', isArchived: false, expectedCurrent: 100, target: 100 },
      ],
    })

    const op = queue[0]
    expect(op.entity).toBe('ledgerAccountReconcile')
    expect(op.payload?.undoReconciliation).toMatchObject({
      operationId: 'op-rewards-1-undo',
      expectedBucketTotal: 787.25,
      expectedRewardsCommitted: 487.25,
    })
  })

  it('offers no Undo when reversing would put a non-card back below zero', () => {
    let queue: QueuedOp[] = []
    const actions = createLedgerAccountActions({
      accounts: [
        { id: 'short', name: 'Old bank', bucket: 'Essentials', kind: 'Bank', remaining: -50, isArchived: false, createdAt: '', updatedAt: '' },
        { id: 'main', name: 'Main bank', bucket: 'Essentials', kind: 'Bank', remaining: 500, isArchived: false, createdAt: '', updatedAt: '' },
      ],
      guardSensitive: () => true,
      enqueue,
      mutateQueue: update => { queue = update(queue) },
      snapshotForUndo: vi.fn(),
      setConfirmModalData: vi.fn(),
    })
    const reconcile = (shortTarget: number, mainTarget: number) => actions.handleReconcileAccounts({
      operationId: `op--`,
      bucket: 'Essentials',
      expectedBucketTotal: 450,
      targets: [
        { id: 'short', name: 'Old bank', kind: 'Bank', isArchived: false, expectedCurrent: -50, target: shortTarget },
        { id: 'main', name: 'Main bank', kind: 'Bank', isArchived: false, expectedCurrent: 500, target: mainTarget },
      ],
    })

    reconcile(0, 500)
    expect(queue.at(-1)?.payload?.undoReconciliation).toBeUndefined()

    // The overdrawn sibling is only sent back unchanged, so this reversal is still allowed.
    reconcile(-50, 400)
    expect(queue.at(-1)?.payload?.undoReconciliation).toBeDefined()
  })
})
