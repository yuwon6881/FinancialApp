import { describe, expect, it } from 'vitest'
import type { LedgerAccount, Transaction } from '../types'
import type { OutboxPayload, QueuedOp } from './outbox'
import { projectAccountBalances } from './accountProjection'

const accounts: LedgerAccount[] = [
  {
    id: 'essentials', name: 'Essentials bank', bucket: 'Essentials', kind: 'Bank',
    isArchived: false, remaining: 100, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  },
  {
    id: 'rewards', name: 'Rewards wallet', bucket: 'Rewards', kind: 'EWallet',
    isArchived: false, remaining: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01',
  },
]

const baseTransaction = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1', date: '2026-08-01', description: 'Lunch', category: 'Food',
  ledgerCategory: 'Essentials', amount: -20, accountId: 'essentials', ...overrides,
})
const op = (overrides: Partial<QueuedOp>): QueuedOp => ({
  id: 'op-1', entity: 'transaction', type: 'add', targetId: 'tx-1', createdAt: 1, retryCount: 0, ...overrides,
})

describe('projectAccountBalances', () => {
  it('updates the statement immediately when a ledger move crosses the close, including undo', () => {
    const card: LedgerAccount = {
      ...accounts[0], id: 'visa', kind: 'CreditCard', remaining: -500,
      statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 80,
    }
    const purchase = baseTransaction({ accountId: 'visa', date: '2026-11-20', amount: -60 })
    const move = (transaction: Transaction, targetDate: string) => op({
      type: 'bulkMove', targetId: 'move-1', payload: { transactions: [transaction], moves: [{ id: transaction.id, targetDate }] },
    })
    const [projected] = projectAccountBalances([card], [move(purchase, '2026-11-14')], [purchase])
    expect(projected).toMatchObject({ remaining: -500, chargedSinceStatement: 20 })
    const [restored] = projectAccountBalances([projected], [move({ ...purchase, date: '2026-11-14' }, purchase.date)])
    expect(restored).toMatchObject({ remaining: -500, chargedSinceStatement: 80 })
  })

  it('does not count a confirmed payment again when retrying a partially completed settlement', () => {
    const payment = baseTransaction({ id: 'payment', category: 'Transfer', ledgerCategory: 'AccountMove', amount: 70, counterAccountId: 'visa' })
    const rebate = baseTransaction({ id: 'rebate', category: 'Cashback', amount: 10, accountId: 'visa' })
    const result = projectAccountBalances([
      { ...accounts[0], remaining: 30 },
      { ...accounts[0], id: 'visa', kind: 'CreditCard', remaining: -10 },
    ], [op({ type: 'bulkAdd', payload: { transactions: [payment, rebate] } })], [payment])
    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(30)
    expect(result.find(account => account.id === 'visa')?.remaining).toBe(0)
  })

  it('projects the payment and rebate in a grouped card settlement before and after sync', () => {
    const card = { ...accounts[0], id: 'visa', kind: 'CreditCard' as const, remaining: -80 }
    const settlement = op({ type: 'bulkAdd', payload: { transactions: [
      baseTransaction({ id: 'payment', category: 'Transfer', ledgerCategory: 'AccountMove', amount: 70, counterAccountId: 'visa' }),
      baseTransaction({ id: 'rebate', category: 'Cashback', amount: 10, accountId: 'visa' }),
    ] } })
    for (const isCompleted of [false, true]) {
      const result = projectAccountBalances([...accounts, card], [{ ...settlement, isCompleted }])
      expect(result.find(account => account.id === 'essentials')?.remaining).toBe(30)
      expect(result.find(account => account.id === 'visa')?.remaining).toBe(0)
    }
  })
  it('sets a queued purchase after the statement close aside for the next statement', () => {
    const card: LedgerAccount = {
      ...accounts[0], id: 'visa', kind: 'CreditCard', remaining: -500,
      statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 40,
    }
    const project = (transaction: Transaction, type: QueuedOp['type'] = 'add', base: Transaction[] = []) =>
      projectAccountBalances([accounts[0], card], [op({ type, targetId: transaction.id, payload: transaction as unknown as OutboxPayload })], base)
        .find(account => account.id === 'visa')

    const purchase = project(baseTransaction({ date: '2026-11-20', amount: -60, accountId: 'visa' }))
    expect(purchase?.remaining).toBe(-560)
    expect(purchase?.chargedSinceStatement).toBe(100)
    // Backdated to the statement period, it joins the statement instead.
    expect(project(baseTransaction({ date: '2026-11-15', amount: -60, accountId: 'visa' }))?.chargedSinceStatement).toBe(40)
    // A payment lowers what is owed and is never a charge.
    const payment = project(baseTransaction({ date: '2026-11-20', category: 'Transfer', ledgerCategory: 'AccountMove', amount: 200, counterAccountId: 'visa' }))
    expect(payment?.remaining).toBe(-300)
    expect(payment?.chargedSinceStatement).toBe(40)
    // Deleting a charge made after the close takes it back out.
    const charged = baseTransaction({ date: '2026-11-20', amount: -40, accountId: 'visa' })
    expect(project(charged, 'delete', [charged])?.chargedSinceStatement).toBe(0)
    // Made just before the close but posted after it, it moves to the next statement...
    expect(project(baseTransaction({ date: '2026-11-14', amount: -60, accountId: 'visa', postsNextStatement: true }))?.chargedSinceStatement).toBe(100)
    // ...but a mark on a purchase from the statement before that changes nothing.
    expect(project(baseTransaction({ date: '2026-10-15', amount: -60, accountId: 'visa', postsNextStatement: true }))?.chargedSinceStatement).toBe(40)
  })

  it('projects an added transaction onto the server account snapshot', () => {
    const result = projectAccountBalances(accounts, [op({ payload: baseTransaction({ id: 'tx-new', amount: -15 }) as unknown as Record<string, unknown>, targetId: 'tx-new' })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(85)
  })

  it('replaces the base effect for an update and removes it for a delete', () => {
    const updated = projectAccountBalances(accounts, [op({
      type: 'update',
      payload: { ...baseTransaction({ amount: -35 }), undoSnapshot: baseTransaction() },
    })], [baseTransaction()])
    expect(updated.find(account => account.id === 'essentials')?.remaining).toBe(85)

    const deleted = projectAccountBalances(accounts, [op({
      type: 'delete',
      payload: { undoSnapshot: baseTransaction() },
    })], [baseTransaction()])
    expect(deleted.find(account => account.id === 'essentials')?.remaining).toBe(120)
  })

  it('projects generated income children without stamping the parent account onto them', () => {
    const result = projectAccountBalances(accounts, [op({
      targetId: 'salary',
      payload: {
        id: 'salary', amount: 100, ledgerCategory: 'Income', category: 'Salary',
        description: 'Salary', date: '2026-08-01', splitAccountIds: { Essentials: 'essentials', Growth: '', Stability: '', Rewards: 'rewards' },
      },
    })], [], {
      essentialsAlloc: 0.5,
      growthAlloc: 0,
      stabilityAlloc: 0,
      rewardsAlloc: 0.5,
    })

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(150)
    expect(result.find(account => account.id === 'rewards')?.remaining).toBe(50)
  })

  it('does not count an IncomeSplit proposal parent as well as its generated children', () => {
    const result = projectAccountBalances(accounts, [op({
      targetId: 'salary',
      payload: {
        id: 'salary', amount: 100, ledgerCategory: 'IncomeSplit:0.5,0,0,0.5', category: 'Salary',
        description: 'Salary', date: '2026-08-01', splitAccountIds: { Essentials: 'essentials', Growth: '', Stability: '', Rewards: 'rewards' },
      },
    })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(150)
    expect(result.find(account => account.id === 'rewards')?.remaining).toBe(50)
  })

  it('handles an in-bucket AccountMove as a zero bucket delta', () => {
    const result = projectAccountBalances([
      { ...accounts[0], remaining: 100 },
      { ...accounts[0], id: 'cash', name: 'Cash', remaining: 0 },
    ], [op({ targetId: 'move', payload: {
      id: 'move', amount: 40, ledgerCategory: 'AccountMove', category: 'Transfer',
      description: 'Move', date: '2026-08-01', accountId: 'essentials', counterAccountId: 'cash',
    } })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(60)
    expect(result.find(account => account.id === 'cash')?.remaining).toBe(40)
  })

  // Mirrors the server: a card may be set below zero, an absent limit keeps the stored one, and
  // leaving the card kind drops the limit.
  it('projects a credit card reconciliation with its negative balance and limit', () => {
    const card: LedgerAccount = {
      id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', creditLimit: 3000,
      isArchived: false, remaining: -100, createdAt: '2026-01-01', updatedAt: '2026-01-01',
    }
    const reconcile = (targets: OutboxPayload[], id: string) => op({
      id,
      entity: 'ledgerAccountReconcile',
      targetId: id,
      payload: { reconciliation: { operationId: id, bucket: 'Essentials', expectedBucketTotal: 0, targets } },
    })

    const kept = projectAccountBalances([card], [reconcile([
      { id: 'visa', name: 'Visa', kind: 'CreditCard', isArchived: false, expectedCurrent: -100, target: -250 },
    ], 'op-keep')])
    expect(kept[0]).toMatchObject({ remaining: -250, creditLimit: 3000 })

    const raised = projectAccountBalances([card], [reconcile([
      { id: 'visa', name: 'Visa', kind: 'CreditCard', isArchived: false, expectedCurrent: -100, target: -100, creditLimit: 5000 },
    ], 'op-raise')])
    expect(raised[0]).toMatchObject({ remaining: -100, creditLimit: 5000, isPendingSync: true })

    const debit = projectAccountBalances([card], [reconcile([
      { id: 'visa', name: 'Visa', kind: 'Card', isArchived: false, expectedCurrent: -100, target: 0 },
    ], 'op-debit')])
    expect(debit[0]).toMatchObject({ kind: 'Card', creditLimit: null })
  })

  it('projects an atomic reconciliation onto existing and new account rows', () => {
    const result = projectAccountBalances(accounts, [op({
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-1',
      payload: {
        reconciliation: {
          operationId: 'reconcile-1',
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: [
            { id: 'essentials', name: 'Essentials bank', kind: 'Bank', isArchived: false, expectedCurrent: 100, target: 60 },
            { id: 'cash-new', name: 'Cash jar', kind: 'Cash', isArchived: false, expectedCurrent: 0, target: 40 },
          ],
        },
      },
    })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(60)
    expect(result.find(account => account.id === 'cash-new')).toMatchObject({
      name: 'Cash jar',
      bucket: 'Essentials',
      kind: 'Cash',
      remaining: 40,
      isPendingSync: true,
      pendingSyncOperationId: 'op-1',
    })
  })

  it('projects reconciliation interest settings onto an existing account', () => {
    const result = projectAccountBalances(accounts, [op({
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-interest',
      payload: {
        reconciliation: {
          operationId: 'reconcile-interest',
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: [{
            id: 'essentials',
            name: 'Main account',
            kind: 'Bank',
            isArchived: false,
            expectedCurrent: 100,
            target: 100,
          }],
        },
      },
    })])

    expect(result.find(account => account.id === 'essentials')).toMatchObject({
      remaining: 100,
    })
  })

  it('preserves an existing account kind when a dashboard correction omits it', () => {
    const result = projectAccountBalances([
      { ...accounts[0], kind: 'Cash', remaining: 100 },
    ], [op({
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-kind',
      payload: {
        reconciliation: {
          operationId: 'reconcile-kind',
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: [{ id: 'essentials', name: 'Essentials bank', isArchived: false, expectedCurrent: 100, target: 125 }],
        },
      },
    })])

    expect(result.find(account => account.id === 'essentials')).toMatchObject({ kind: 'Cash', remaining: 125 })
  })

  it('preserves a failed queued reconciliation projection', () => {
    const result = projectAccountBalances(accounts, [op({
      id: 'failed-reconcile-op',
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-failed',
      retryCount: 5,
      lastError: 'Account reconciliation could not be saved.',
      payload: {
        reconciliation: {
          operationId: 'reconcile-failed',
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: [
            { id: 'essentials', name: 'Essentials bank', kind: 'Bank', isArchived: false, expectedCurrent: 100, target: 60 },
            { id: 'cash-new', name: 'Cash jar', kind: 'Cash', isArchived: false, expectedCurrent: 0, target: 40 },
          ],
        },
      },
    })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(60)
    expect(result.find(account => account.id === 'cash-new')?.remaining).toBe(40)
  })

  it('projects a queued bucket transfer across two accounts', () => {
    const result = projectAccountBalances(accounts, [op({
      targetId: 'tx-transfer-queued',
      payload: {
        id: 'tx-transfer-queued',
        amount: 30,
        ledgerCategory: 'Transfer:Essentials->Rewards',
        category: 'Transfer',
        description: 'Move to rewards',
        date: '2026-08-15',
        accountId: 'essentials',
        counterAccountId: 'rewards',
      },
    })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(70)
    expect(result.find(account => account.id === 'rewards')?.remaining).toBe(30)
  })

  it('projects a queued reconciliation with an archived account', () => {
    const result = projectAccountBalances(accounts, [op({
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-archive',
      payload: {
        reconciliation: {
          operationId: 'reconcile-archive',
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: [
            { id: 'essentials', name: 'Essentials bank', kind: 'Bank', isArchived: true, expectedCurrent: 100, target: 0 },
            { id: 'essentials-2', name: 'New Essentials', kind: 'Bank', isArchived: false, expectedCurrent: 0, target: 100 },
          ],
        },
      },
    })])

    expect(result.find(account => account.id === 'essentials')).toMatchObject({
      remaining: 0,
      isArchived: true,
    })
    expect(result.find(account => account.id === 'essentials-2')).toMatchObject({
      remaining: 100,
      isArchived: false,
    })
  })

  it('projects a failed transaction op while it remains queued in outbox', () => {
    const result = projectAccountBalances(accounts, [op({
      id: 'failed-tx-op',
      entity: 'transaction',
      targetId: 'tx-failed',
      retryCount: 2,
      lastError: 'Network error',
      payload: baseTransaction({ id: 'tx-failed', amount: -40 }) as unknown as OutboxPayload,
    })])

    expect(result.find(account => account.id === 'essentials')?.remaining).toBe(60)
  })

  it('marks only changed accounts as pending sync during reconciliation and clears when completed', () => {
    const bucketAccounts: LedgerAccount[] = [
      { id: 'acc-1', name: 'Checking', bucket: 'Essentials', kind: 'Bank', isArchived: false, remaining: 100, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'acc-2', name: 'Savings', bucket: 'Essentials', kind: 'Bank', isArchived: false, remaining: 200, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    ]

    const pendingResult = projectAccountBalances(bucketAccounts, [op({
      id: 'reconcile-op-1',
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-1',
      payload: {
        reconciliation: {
          operationId: 'reconcile-1',
          bucket: 'Essentials',
          expectedBucketTotal: 300,
          targets: [
            { id: 'acc-1', name: 'Checking', kind: 'Bank', isArchived: false, expectedCurrent: 100, target: 150 },
            { id: 'acc-2', name: 'Savings', kind: 'Bank', isArchived: false, expectedCurrent: 200, target: 200 },
          ],
        },
      },
    })])

    const changedAcc = pendingResult.find(a => a.id === 'acc-1')
    const unchangedAcc = pendingResult.find(a => a.id === 'acc-2')
    expect(changedAcc?.remaining).toBe(150)
    expect(changedAcc?.isPendingSync).toBe(true)
    expect(changedAcc?.pendingSyncOperationId).toBe('reconcile-op-1')
    expect(unchangedAcc?.remaining).toBe(200)
    expect(unchangedAcc?.isPendingSync).toBeUndefined()
    expect(unchangedAcc?.pendingSyncOperationId).toBeUndefined()

    // When completed, isPendingSync and pendingSyncOperationId are cleared
    const completedResult = projectAccountBalances(bucketAccounts, [op({
      id: 'reconcile-op-1',
      entity: 'ledgerAccountReconcile',
      targetId: 'reconcile-1',
      isCompleted: true,
      payload: {
        reconciliation: {
          operationId: 'reconcile-1',
          bucket: 'Essentials',
          expectedBucketTotal: 300,
          targets: [
            { id: 'acc-1', name: 'Checking', kind: 'Bank', isArchived: false, expectedCurrent: 100, target: 150 },
            { id: 'acc-2', name: 'Savings', kind: 'Bank', isArchived: false, expectedCurrent: 200, target: 200 },
          ],
        },
      },
    })])

    const completedChangedAcc = completedResult.find(a => a.id === 'acc-1')
    expect(completedChangedAcc?.remaining).toBe(150)
    expect(completedChangedAcc?.isPendingSync).toBe(false)
    expect(completedChangedAcc?.pendingSyncOperationId).toBeUndefined()
  })

  it('projects a queued bill payment onto the paying account and credit card statement', () => {
    const card: LedgerAccount = {
      ...accounts[0], id: 'visa', kind: 'CreditCard', remaining: -200,
      statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 30,
    }
    const settleOp = op({
      id: 'op-bill',
      entity: 'recurringOccurrence',
      type: 'settle',
      targetId: 'rp-1:2026-11-20',
      payload: {
        recurringPaymentId: 'rp-1',
        occurrenceDate: '2026-11-20',
        status: 'Paid',
        accountId: 'visa',
        optimisticTransaction: baseTransaction({
          id: 'tx-bill-1',
          date: '2026-11-20',
          amount: -45,
          accountId: 'visa',
          recurringPaymentId: 'rp-1',
          recurringOccurrenceDate: '2026-11-20',
        }) as unknown as OutboxPayload,
      },
    })

    const projected = projectAccountBalances([accounts[0], card], [settleOp])
    expect(projected.find(a => a.id === 'visa')).toMatchObject({ remaining: -245, chargedSinceStatement: 75 })

    // Already present in the server snapshot: must not double-count.
    const confirmedTx = baseTransaction({ id: 'tx-bill-1', date: '2026-11-20', amount: -45, accountId: 'visa' })
    const afterRefresh = projectAccountBalances([accounts[0], card], [{ ...settleOp, isCompleted: true }], [confirmedTx])
    expect(afterRefresh.find(a => a.id === 'visa')).toMatchObject({ remaining: -200, chargedSinceStatement: 30 })

    // Skipping a bill moves no money.
    const skipOp = op({
      id: 'op-skip',
      entity: 'recurringOccurrence',
      type: 'settle',
      targetId: 'rp-1:2026-11-20',
      payload: {
        status: 'Discarded',
        optimisticTransaction: baseTransaction({ id: 'tx-skip', amount: 0, ledgerCategory: 'Discarded', accountId: 'visa' }) as unknown as OutboxPayload,
      },
    })
    expect(projectAccountBalances([accounts[0], card], [skipOp]).find(a => a.id === 'visa')?.remaining).toBe(-200)
  })

  it('projects legacy payEarly settlements onto the paying account', () => {
    const payEarly = op({
      id: 'op-early',
      entity: 'recurringPayment',
      type: 'payEarly',
      targetId: 'rp-1',
      payload: {
        accountId: 'essentials',
        optimisticTransaction: baseTransaction({ id: 'tx-early', amount: -30, accountId: 'essentials' }) as unknown as OutboxPayload,
      },
    })
    const result = projectAccountBalances(accounts, [payEarly])
    expect(result.find(a => a.id === 'essentials')?.remaining).toBe(70)
  })

  it('projects reward claim, unclaim, and claimed-reward delete onto the Rewards account', () => {
    const rewardsAccounts = [accounts[0], { ...accounts[1], remaining: 300 }]
    const purchaseOp = op({
      id: 'op-claim',
      entity: 'wishlistItem',
      type: 'purchase',
      targetId: '7',
      createdAt: 1,
      payload: { name: 'Headphones', price: 120, date: '2026-08-10', purchaseTransactionId: 'tx-claim-7', accountId: 'rewards' },
    })

    const afterClaim = projectAccountBalances(rewardsAccounts, [purchaseOp])
    expect(afterClaim.find(a => a.id === 'rewards')?.remaining).toBe(180)

    // Unclaiming an already-queued claim restores the balance to 300.
    const unclaimQueued = op({
      id: 'op-unclaim',
      entity: 'wishlistItem',
      type: 'unpurchase',
      targetId: '7',
      createdAt: 2,
      payload: { purchaseTransactionId: 'tx-claim-7' },
    })
    expect(projectAccountBalances(rewardsAccounts, [purchaseOp, unclaimQueued]).find(a => a.id === 'rewards')?.remaining).toBe(300)

    // Deleting the reward gives the claim back too, even when its saved copy is from before the claim.
    const deleteQueued = op({
      id: 'op-del-queued',
      entity: 'wishlistItem',
      type: 'delete',
      targetId: '7',
      createdAt: 2,
      payload: { undoSnapshot: { id: 7, isPurchased: false } },
    })
    expect(projectAccountBalances(rewardsAccounts, [purchaseOp, deleteQueued]).find(a => a.id === 'rewards')?.remaining).toBe(300)

    // Deleting a confirmed claimed reward restores its linked transaction amount.
    const confirmedClaimTx = baseTransaction({
      id: 'tx-claim-7',
      ledgerCategory: 'Rewards',
      amount: -120,
      accountId: 'rewards',
      wishlistItemId: 7,
    })
    const deleteClaimed = op({
      id: 'op-del-wish',
      entity: 'wishlistItem',
      type: 'delete',
      targetId: '7',
      createdAt: 3,
      payload: { undoSnapshot: { id: 7, isPurchased: true, purchaseTransactionId: 'tx-claim-7' } },
    })
    expect(projectAccountBalances(rewardsAccounts, [deleteClaimed], [confirmedClaimTx]).find(a => a.id === 'rewards')?.remaining).toBe(420)
  })
})
