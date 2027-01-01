import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DraftTransaction, LedgerAccount, Transaction } from '../../types'
import type { QueuedOp } from '../../lib/outbox'
import { enqueue } from '../../lib/outboxEnqueue'
import { useTransactionActions } from './useTransactionActions'

const documents = vi.hoisted(() => ({
  loadDraftTransactionDocumentChanges: vi.fn(async () => ({ pending: [], unlinkIds: [4] })),
  saveDraftTransactionDocumentChanges: vi.fn(async () => undefined),
  deleteDraftTransactionDocumentChanges: vi.fn(async () => undefined),
  loadManyDraftTransactionDocumentChanges: vi.fn(async (_owner: string, ids: readonly string[]) =>
    new Map(ids.map(id => [id, { pending: id === 'draft-1' ? [{}, {}] : [], unlinkIds: [] }]))),
  deleteManyDraftTransactionDocumentChanges: vi.fn(async () => undefined),
}))
vi.mock('../../lib/draftTransactionDocuments', () => documents)

const entry = (id: string, extra: Partial<Transaction> = {}): Transaction => ({
  id, date: '2026-06-15', description: id, category: 'Food', ledgerCategory: 'Essentials', amount: -10, accountId: 'e1', ...extra,
})
const account = (id: string, bucket: LedgerAccount['bucket']) =>
  ({ id, name: id, bucket, kind: 'Bank', isArchived: false, remaining: 0 }) as LedgerAccount

function setup(options: { transactions?: Transaction[]; accounts?: LedgerAccount[]; failed?: QueuedOp[] } = {}) {
  let queue: QueuedOp[] = []
  let failed = options.failed ?? []
  const drafts: DraftTransaction[] = []
  const deps = {
    username: 'me',
    draftTransactions: drafts,
    getDraftTransactions: () => drafts,
    addDraftTransactions: vi.fn((added: readonly DraftTransaction[]) => { drafts.push(...added) }),
    allTransactions: options.transactions ?? [],
    allAccounts: options.accounts ?? [],
    allCategories: [],
    allSavingsGoals: [],
    guardSensitive: () => true,
    createLocalId: (prefix: string) => `${prefix}-new`,
    enqueue,
    mutateQueue: (update: (previous: QueuedOp[]) => QueuedOp[]) => { queue = update(queue) },
    mutateFailedOps: (update: (previous: QueuedOp[]) => QueuedOp[]) => { failed = update(failed) },
    getFailedOps: () => failed,
    snapshotForUndo: vi.fn(),
    pendingTransactionDocumentsRef: { current: new Map() },
    pendingTransactionDocumentDeletesRef: { current: new Map() },
    setDeletingTxId: vi.fn(),
    showToast: vi.fn(),
  }
  const { result } = renderHook(() => useTransactionActions(deps as unknown as Parameters<typeof useTransactionActions>[0]))
  return { actions: result.current, deps, drafts, queue: () => queue, failed: () => failed }
}

beforeEach(() => vi.clearAllMocks())

describe('what an Undo needs of a salary', () => {
  const salary = entry('salary', { ledgerCategory: 'Income', amount: 100, accountId: null })
  const legs = ['Essentials', 'Growth', 'Rewards'].map(bucket =>
    entry(`salary-split-${bucket}`, { ledgerCategory: `Transfer:Income->${bucket}`, amount: 30, accountId: `was-${bucket}` }))
  const accounts = [account('e1', 'Essentials'), account('s1', 'Stability')]
  const splitAccountIds = { Essentials: 'was-Essentials', Growth: 'was-Growth', Stability: 's1', Rewards: 'was-Rewards' }

  it('keeps the account of every bucket when it is deleted or edited', () => {
    const test = setup({ transactions: [salary, ...legs], accounts })
    act(() => test.actions.handleDeleteTransaction('salary-split-Growth'))
    expect(test.queue()).toMatchObject([{ type: 'delete', targetId: 'salary', payload: { undoSnapshot: { id: 'salary', splitAccountIds } } }])

    const edited = setup({ transactions: [salary, ...legs], accounts })
    act(() => edited.actions.handleUpdateTransaction('salary', { ...salary, amount: 120 }))
    expect(edited.queue()).toMatchObject([{ type: 'update', payload: { amount: 120, undoSnapshot: { amount: 100, splitAccountIds } } }])
  })
})

describe('returning a refused entry to the drafts', () => {
  const refused = (id: string, type: QueuedOp['type'], payload: QueuedOp['payload'], targetId = 'tx-1'): QueuedOp =>
    ({ id, entity: 'transaction', type, targetId, payload, createdAt: 1, retryCount: 1, lastError: 'Closed account' })

  it('brings back the entry as last edited, with its files and the same Ledger id', async () => {
    const test = setup({ failed: [
      refused('add', 'add', { ...entry('tx-1'), postedAt: '2026-06-15T01:00:00Z' }),
      refused('edit', 'update', { ...entry('tx-1', { amount: -12 }), undoSnapshot: entry('tx-1') }),
      refused('other', 'add', { ...entry('tx-2') }, 'tx-2'),
    ] })
    await expect(test.actions.handleReturnRefusedToDrafts('add')).resolves.toBe(true)

    expect(test.drafts).toEqual([{ ...entry('draft-new', { description: 'tx-1', amount: -12 }), ledgerId: 'tx-1', isPendingSync: true }])
    expect(test.failed().map(op => op.id)).toEqual(['other'])
    expect(documents.saveDraftTransactionDocumentChanges).toHaveBeenCalledWith('me', 'draft-new', { pending: [], unlinkIds: [4] })
    expect(documents.deleteDraftTransactionDocumentChanges).toHaveBeenCalledWith('me', 'tx-1')
  })

  it('leaves the refused entry where it is when the device has no room for the draft', async () => {
    const test = setup({ failed: [refused('add', 'add', { ...entry('tx-1') })] })
    test.deps.addDraftTransactions.mockImplementation(() => { throw new Error('No room') })
    await expect(test.actions.handleReturnRefusedToDrafts('add')).resolves.toBe(false)
    expect(test.failed()).toHaveLength(1)
    expect(test.deps.showToast).toHaveBeenCalledWith('No room', 'Drafts', 'error')
  })
})

describe('files of a whole draft queue', () => {
  it('counts them with one read', async () => {
    const test = setup()

    await expect(test.actions.countDraftTransactionDocuments(['draft-1', 'draft-2'])).resolves.toEqual({ 'draft-1': 2, 'draft-2': 0 })

    expect(documents.loadManyDraftTransactionDocumentChanges).toHaveBeenCalledTimes(1)
    expect(documents.loadDraftTransactionDocumentChanges).not.toHaveBeenCalled()
  })
})
