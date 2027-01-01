import { describe, expect, it } from 'vitest'
import type { LedgerAccount, RecurringPayment } from '../types'
import type { QueuedOp } from './outbox'
import { migrateAccountPlacementOperations, resolveAccountPlacementOperation } from './accountPlacementMigration'

const buckets = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const

function account(id: string, bucket: LedgerAccount['bucket'], overrides: Partial<LedgerAccount> = {}): LedgerAccount {
  return {
    id,
    name: id,
    bucket,
    kind: 'Bank',
    isArchived: false,
    remaining: 0,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  }
}

function op(overrides: Partial<QueuedOp>): QueuedOp {
  return {
    id: 'op-1',
    entity: 'transaction',
    type: 'add',
    targetId: 'tx-1',
    createdAt: 1,
    retryCount: 0,
    ...overrides,
  }
}

describe('migrateAccountPlacementOperations', () => {
  it('fills unambiguous placements for ordinary, income, recurring and reward operations', () => {
    const accounts = buckets.map(bucket => account(`acct-${bucket.toLowerCase()}`, bucket))
    const income = op({
      id: 'income-op',
      targetId: 'income-1',
      payload: { ledgerCategory: 'IncomeSplit:25,25,25,25', splitAccountIds: {} },
    })
    const recurring = op({
      id: 'recurring-op',
      entity: 'recurringPayment',
      targetId: 'bill-1',
      payload: { ledgerCategory: 'Essentials', accountId: undefined },
    })
    const reward = op({
      id: 'reward-op',
      entity: 'wishlistItem',
      type: 'purchase',
      targetId: '7',
      payload: { accountId: undefined },
    })

    const result = migrateAccountPlacementOperations([
      income,
      recurring,
      reward,
      op({
        id: 'ordinary-op',
        targetId: 'expense-1',
        payload: { ledgerCategory: 'Growth', accountId: undefined },
      }),
    ], [], accounts)

    expect(result.failedOps).toEqual([])
    expect(result.reviewCount).toBe(0)
    expect(result.pendingOps.find(item => item.id === 'ordinary-op')?.payload?.accountId).toBe('acct-growth')
    expect(result.pendingOps.find(item => item.id === 'recurring-op')?.payload?.accountId).toBe('acct-essentials')
    expect(result.pendingOps.find(item => item.id === 'reward-op')?.payload?.accountId).toBe('acct-rewards')
    expect(result.pendingOps.find(item => item.id === 'income-op')?.payload?.splitAccountIds).toEqual({
      Essentials: 'acct-essentials',
      Growth: 'acct-growth',
      Stability: 'acct-stability',
      Rewards: 'acct-rewards',
    })
  })

  it('moves ambiguous pending operations to failed review without changing their identity', () => {
    const accounts = [
      account('essentials-1', 'Essentials'),
      account('essentials-2', 'Essentials'),
      account('growth-1', 'Growth'),
      account('stability-1', 'Stability'),
      account('rewards-1', 'Rewards'),
    ]
    const original = op({
      id: 'ambiguous-op',
      targetId: 'expense-1',
      payload: { ledgerCategory: 'Essentials', accountId: undefined, date: '2026-08-10' },
    })

    const result = migrateAccountPlacementOperations([original], [], accounts)

    expect(result.pendingOps).toEqual([])
    expect(result.failedOps).toHaveLength(1)
    expect(result.failedOps[0]).toMatchObject({
      id: original.id,
      targetId: original.targetId,
      payload: original.payload,
      needsAccountReview: true,
      needsAccountReviewBuckets: ['Essentials'],
    })
    expect(result.failedOps[0].lastError).toContain('Needs account')
  })

  it('requeues a review-blocked operation once its account becomes unambiguous', () => {
    const blocked = op({
      id: 'blocked-op',
      targetId: 'expense-1',
      payload: { ledgerCategory: 'Rewards', date: '2026-08-10' },
      needsAccountReview: true,
      needsAccountReviewBuckets: ['Rewards'],
      lastError: 'Needs account: choose a live account for Rewards.',
    })

    const result = migrateAccountPlacementOperations(
      [],
      [blocked],
      [
        account('essentials-1', 'Essentials'),
        account('growth-1', 'Growth'),
        account('stability-1', 'Stability'),
        account('rewards-1', 'Rewards'),
      ],
    )

    expect(result.failedOps).toEqual([])
    expect(result.pendingOps).toHaveLength(1)
    expect(result.pendingOps[0]).toMatchObject({
      id: blocked.id,
      targetId: blocked.targetId,
      payload: { ...blocked.payload, accountId: 'rewards-1' },
      needsAccountReview: false,
    })
    expect(result.pendingOps[0].lastError).toBeUndefined()
  })

  it('leaves a server-refused operation in failedOps even when its placement is already valid', () => {
    const refused = op({
      id: 'reconcile-op',
      entity: 'ledgerAccountReconcile',
      type: 'add',
      targetId: 'reconcile-1',
      payload: {
        reconciliation: {
          bucket: 'Essentials',
          adjustmentAccountId: 'essentials-1',
          expectedBucketTotal: 100,
          targets: [{ id: 'essentials-1', expectedCurrent: 100, target: 250 }],
        },
      },
      lastError: 'Choose a live default account before reconciling.',
    })

    const result = migrateAccountPlacementOperations([], [refused], [account('essentials-1', 'Essentials')])

    expect(result.changed).toBe(false)
    expect(result.pendingOps).toEqual([])
    expect(result.failedOps).toEqual([refused])
  })
})

describe('a due bill waiting to be sent', () => {
  const settle = (payload: QueuedOp['payload']) => op({
    entity: 'recurringOccurrence', type: 'settle', targetId: 'bill-1:2026-08-15',
    payload: { recurringPaymentId: 'bill-1', status: 'Paid', ...payload },
  })
  const row = { id: 'tx-1', ledgerCategory: 'Essentials', accountId: 'daily', amount: -50 }
  const movedBill = { id: 'bill-1', ledgerCategory: 'Rewards', accountId: 'fun' } as RecurringPayment

  it('stays in the account and bucket it came due in after the bill moved', () => {
    const accounts = [account('daily', 'Essentials'), account('second', 'Essentials'), account('fun', 'Rewards')]
    const waiting = settle({ accountId: 'daily', optimisticTransaction: row })
    const result = migrateAccountPlacementOperations([waiting], [], accounts, [movedBill])

    expect(result.failedOps).toEqual([])
    expect(result.pendingOps[0].payload).toMatchObject({ accountId: 'daily' })
  })

  it('moves the Ledger row along when another account has to pay', () => {
    const accounts = [account('daily', 'Essentials', { isArchived: true }), account('second', 'Essentials'), account('fun', 'Rewards')]
    const result = migrateAccountPlacementOperations([settle({ accountId: 'daily', optimisticTransaction: row })], [], accounts, [movedBill])
    expect(result.pendingOps[0].payload).toMatchObject({ accountId: 'second', optimisticTransaction: { accountId: 'second' } })

    const chosen = resolveAccountPlacementOperation(settle({ optimisticTransaction: row }), { Essentials: 'second' })
    expect(chosen.payload).toMatchObject({ accountId: 'second', optimisticTransaction: { accountId: 'second' } })
  })

  it('never asks for an account to skip a bill', () => {
    const accounts = [account('daily', 'Essentials'), account('second', 'Essentials')]
    const skipped = settle({ status: 'Discarded', optimisticTransaction: { ...row, accountId: undefined, ledgerCategory: 'Discarded' } })
    expect(migrateAccountPlacementOperations([skipped], [], accounts, [])).toMatchObject({ pendingOps: [skipped], failedOps: [], reviewCount: 0 })
  })
})

describe('accounts changed or added offline', () => {
  it('keeps an op on a newly added offline account instead of rewriting or failing it', () => {
    const accounts = [
      account('essentials-1', 'Essentials'),
      account('essentials-new', 'Essentials', { isPendingSync: true }),
    ]
    const addAccount = op({
      id: 'op-add-acct',
      entity: 'ledgerAccount',
      type: 'add',
      targetId: 'essentials-new',
      payload: { id: 'essentials-new', name: 'Travel card', bucket: 'Essentials', kind: 'Bank' },
    })
    const spend = op({
      id: 'op-spend',
      entity: 'transaction',
      type: 'add',
      targetId: 'tx-new',
      payload: { ledgerCategory: 'Essentials', accountId: 'essentials-new', amount: -25 },
    })

    const result = migrateAccountPlacementOperations([addAccount, spend], [], accounts)

    expect(result.failedOps).toEqual([])
    expect(result.reviewCount).toBe(0)
    expect(result.pendingOps.find(item => item.id === 'op-spend')?.payload?.accountId).toBe('essentials-new')
  })

  it('keeps an op on an existing account that was renamed or reconciled offline', () => {
    const accounts = [
      account('essentials-1', 'Essentials', { isPendingSync: true }),
      account('essentials-2', 'Essentials'),
    ]
    const rename = op({
      id: 'op-rename',
      entity: 'ledgerAccount',
      type: 'update',
      targetId: 'essentials-1',
      payload: { id: 'essentials-1', name: 'Main Bank', bucket: 'Essentials', kind: 'Bank', isArchived: false },
    })
    const spend = op({
      id: 'op-spend',
      entity: 'transaction',
      type: 'add',
      targetId: 'tx-1',
      payload: { ledgerCategory: 'Essentials', accountId: 'essentials-1', amount: -10 },
    })

    const result = migrateAccountPlacementOperations([rename, spend], [], accounts)

    expect(result.failedOps).toEqual([])
    expect(result.reviewCount).toBe(0)
    expect(result.pendingOps.find(item => item.id === 'op-spend')?.payload?.accountId).toBe('essentials-1')
  })

  it('does not treat an account queued for deletion as live', () => {
    const accounts = [
      account('essentials-1', 'Essentials', { isPendingDelete: true }),
      account('essentials-2', 'Essentials'),
    ]
    const missing = op({
      id: 'op-missing',
      entity: 'transaction',
      type: 'add',
      targetId: 'tx-1',
      payload: { ledgerCategory: 'Essentials', accountId: undefined, amount: -10 },
    })

    const result = migrateAccountPlacementOperations([missing], [], accounts)

    expect(result.failedOps).toEqual([])
    expect(result.pendingOps[0].payload?.accountId).toBe('essentials-2')
  })
})
