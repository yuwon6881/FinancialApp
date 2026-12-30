import { describe, expect, it } from 'vitest'
import { enqueue } from './outboxEnqueue'
import { unsentEntriesIn } from './outboxDependents'
import type { EntityKind, OpType, OutboxPayload, QueuedOp } from './outbox'

/** What someone does with no connection, in order. */
function offline(...steps: Array<[EntityKind, OpType, string, OutboxPayload?]>): QueuedOp[] {
  return steps.reduce<QueuedOp[]>((queue, [entity, type, id, payload]) => enqueue(queue, entity, type, id, payload), [])
}
const order = (queue: QueuedOp[]) => queue.map(op => `${op.entity}:${op.type}`)

const wallet: [EntityKind, OpType, string, OutboxPayload] = ['ledgerAccount', 'add', 'acct-1', { name: 'Wallet', bucket: 'Essentials' }]
const lunch: [EntityKind, OpType, string, OutboxPayload] = ['transaction', 'add', 'tx-1', { description: 'Lunch', category: 'Food', amount: -12, accountId: 'acct-1' }]
const countedCash: [EntityKind, OpType, string, OutboxPayload] = ['ledgerAccountReconcile', 'add', 'rec-1', {
  reconciliation: { bucket: 'Essentials', targets: [{ id: 'acct-1', name: 'Wallet', expectedName: 'Wallet', expectedCurrent: -12, target: 100 }] },
} as unknown as OutboxPayload]

describe('changes made one after the other with no connection', () => {
  it('renames a new account after its corrected balance, which names it as it was', () => {
    const queue = offline(wallet, countedCash, ['ledgerAccount', 'update', 'acct-1', { name: 'Cash' }])
    expect(order(queue)).toEqual(['ledgerAccount:add', 'ledgerAccountReconcile:add', 'ledgerAccount:update'])
    expect(queue[0].payload).toMatchObject({ name: 'Wallet' })
  })

  it('still folds a rename into a new account nothing was made on', () => {
    const queue = offline(wallet, ['ledgerAccount', 'update', 'acct-1', { name: 'Cash' }])
    expect(order(queue)).toEqual(['ledgerAccount:add'])
    expect(queue[0].payload).toMatchObject({ name: 'Cash' })
  })

  it('keeps a new account that entries wait on, and lets the server answer the delete', () => {
    expect(order(offline(wallet, lunch, ['ledgerAccount', 'delete', 'acct-1'])))
      .toEqual(['ledgerAccount:add', 'transaction:add', 'ledgerAccount:delete'])
    expect(offline(wallet, ['ledgerAccount', 'delete', 'acct-1'])).toEqual([])
  })

  it('changes or deletes an entry after the balance that was corrected with it in place', () => {
    const edited = offline(lunch, countedCash, ['transaction', 'update', 'tx-1', { amount: -21 }])
    expect(order(edited)).toEqual(['transaction:add', 'ledgerAccountReconcile:add', 'transaction:update'])
    expect(edited[0].payload).toMatchObject({ amount: -12 })

    expect(order(offline(lunch, countedCash, ['transaction', 'delete', 'tx-1'])))
      .toEqual(['transaction:add', 'ledgerAccountReconcile:add', 'transaction:delete'])
  })

  it('folds an entry made after the corrected balance as usual, and keeps the correction', () => {
    expect(order(offline(countedCash, lunch, ['transaction', 'update', 'tx-1', { amount: -21 }])))
      .toEqual(['ledgerAccountReconcile:add', 'transaction:add'])
    expect(order(offline(countedCash, lunch, ['transaction', 'delete', 'tx-1'])))
      .toEqual(['ledgerAccountReconcile:add'])
  })

  it('moves an entry to a category or account added after it only once that one is there', () => {
    const toCategory = offline(lunch,
      ['category', 'add', 'cat-1', { name: 'Dining' }],
      ['transaction', 'update', 'tx-1', { category: 'dining ', amount: -12 }])
    expect(order(toCategory)).toEqual(['transaction:add', 'category:add', 'transaction:update'])

    const toAccount = offline(['transaction', 'add', 'tx-1', { category: 'Food', accountId: 'acct-0' }], wallet,
      ['transaction', 'update', 'tx-1', { accountId: 'acct-1' }],
      ['transaction', 'update', 'tx-1', { accountId: 'acct-1', amount: -5 }])
    expect(order(toAccount)).toEqual(['transaction:add', 'ledgerAccount:add', 'transaction:update'])
    expect(toAccount[2].payload).toMatchObject({ accountId: 'acct-1', amount: -5 })
  })

  it('restricts a new category after the entries already filed under it', () => {
    const queue = offline(['category', 'add', 'cat-1', { name: 'Food' }], lunch, ['category', 'update', 'cat-1', { type: 'inflow' }])
    expect(order(queue)).toEqual(['category:add', 'transaction:add', 'category:update'])
    expect(order(offline(['category', 'add', 'cat-1', { name: 'Food' }], lunch, ['category', 'delete', 'cat-1', { replacementCategoryId: 'cat-2' }])))
      .toEqual(['category:add', 'transaction:add', 'category:delete'])
  })

  it('keeps a new holding that trades wait on', () => {
    expect(order(offline(
      ['investmentInstrument', 'add', 'ins-1', { symbol: 'VWRA' } as unknown as OutboxPayload],
      ['investmentActivity', 'add', 'act-1', { instrumentId: 'ins-1' } as unknown as OutboxPayload],
      ['investmentInstrument', 'delete', 'ins-1'],
    ))).toEqual(['investmentInstrument:add', 'investmentActivity:add', 'investmentInstrument:delete'])
  })
})

describe('unsentEntriesIn', () => {
  it('counts entries added to or moved into a category that the server cannot count yet', () => {
    const queue = offline(lunch,
      ['transaction', 'bulkAdd', 'bulk', { transactions: [{ id: 'a', category: 'food' }, { id: 'b', category: 'Other' }] } as unknown as OutboxPayload],
      ['transaction', 'update', 'tx-8', { category: 'Food', undoSnapshot: { id: 'tx-8', category: 'Other' } } as unknown as OutboxPayload],
      ['transaction', 'update', 'tx-9', { category: 'Food', undoSnapshot: { id: 'tx-9', category: 'Food' } } as unknown as OutboxPayload])
    expect(unsentEntriesIn(queue, 'Food')).toBe(3)
    expect(unsentEntriesIn(queue, 'Travel')).toBe(0)
  })
})
