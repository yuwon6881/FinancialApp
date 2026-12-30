import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SavingsGoal, WishlistItem } from '../../types'
import { applyOpsToList, enqueue, type QueuedOp } from '../../lib/outbox'
import { createWishlistSavingsActions } from './wishlistSavingsActions'

const reward = (id: number, over: Partial<WishlistItem> = {}): WishlistItem => ({
  id, name: `Reward ${id}`, price: 50, priority: 'Medium', isPurchased: false, isActive: false,
  createdAt: `2026-01-0${id}T00:00:00.000Z`, ...over,
})

const goal: SavingsGoal = {
  id: 7, name: 'Insurance', fundingBucket: 'Rewards', targetAmount: 300, earmarkedAmount: 300, targetDate: '2026-12-10',
  priority: 'Medium', status: 'active', isRecurring: true, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '2026-01-01T00:00:00.000Z',
}

function harness(wishlist: WishlistItem[] = [], savingsGoals: SavingsGoal[] = []) {
  let queue: QueuedOp[] = []
  const setConfirmModalData = vi.fn()
  const nothing = vi.fn()
  const actions = createWishlistSavingsActions({
    savingsGoals: [],
    allWishlist: wishlist,
    allSavingsGoals: savingsGoals,
    currency: 'MYR',
    editingPendingId: null,
    guardSensitive: () => true,
    showToast: nothing,
    setConfirmModalData,
    setEditingPendingId: nothing,
    enqueue,
    mutateQueue: update => { queue = typeof update === 'function' ? update(queue) : update },
    snapshotForUndo: nothing,
    setSavingsGoals: nothing,
    beginDirectSync: nothing,
    endDirectSync: nothing,
    getGoal: () => undefined,
    getActiveGoalIds: () => [],
    addPendingLedgerTransaction: nothing,
    replacePendingLedgerTransaction: nothing,
    removePendingLedgerTransaction: nothing,
    setDeletingTransactionId: nothing,
    refreshAll: async () => undefined,
  })
  return { actions, setConfirmModalData, queued: () => queue }
}

describe('rewards', () => {
  afterEach(() => { vi.useRealTimers() })

  it('records a claim at the time it is made, so it sorts with the rest of the day', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T01:15:00.000Z') })
    const { actions, queued } = harness([reward(1)])
    actions.handlePurchaseWishlistItem(1, '2026-12-30', 'tng')
    actions.handlePurchaseWishlistItem(1, '2026-12-12', 'tng')
    expect(queued()[0].payload).toMatchObject({ date: '2026-12-30', postedAt: '2026-12-30T01:15:00.000Z' })
    expect(applyOpsToList([reward(1)], queued(), 'wishlistItem')[0]).toMatchObject({ purchasedAt: '2026-12-30T01:15:00.000Z' })
  })

  it('shows a claim for an earlier day as bought on that day', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T01:15:00.000Z') })
    const { actions, queued } = harness([reward(1)])
    actions.handlePurchaseWishlistItem(1, '2026-12-12', 'tng')
    expect(applyOpsToList([reward(1)], queued(), 'wishlistItem')[0]).toMatchObject({ purchasedAt: '2026-12-12' })
  })

  it('remembers which reward the focus was taken from, and hands it back on Undo', () => {
    const list = [reward(1, { isActive: true }), reward(2)]
    const { actions, queued } = harness(list)
    actions.handleUpdateWishlistItem(2, { ...list[1], isActive: true })
    expect(queued()[0].payload?.focusTakenFrom).toBe(1)
    const focused = applyOpsToList(list, queued(), 'wishlistItem')
    expect(focused.filter(item => item.isActive).map(item => item.id)).toEqual([2])

    const undone = applyOpsToList(focused, enqueue([], 'wishlistItem', 'update', '2', { ...list[1], focusReturnsTo: 1 }), 'wishlistItem')
    expect(undone.filter(item => item.isActive).map(item => item.id)).toEqual([1])
  })

  it('names a reward that has not synced yet when asking to delete it', () => {
    const { actions, setConfirmModalData } = harness([reward(1, { name: 'Camera', isPendingSync: true })])
    actions.requestDeleteWishlistItem(1)
    expect(setConfirmModalData.mock.calls[0][0].message).toContain('Camera')
  })
})

describe('commitments', () => {
  it('keeps a round completed elsewhere when an edit made before it is saved', () => {
    const rolledOn = { ...goal, targetDate: '2027-12-10', earmarkedAmount: 0 }
    const { actions, queued } = harness([], [rolledOn])
    actions.handleUpdateSavingsGoal(7, { ...goal, name: 'Car insurance' }, goal)
    expect(queued()[0].payload).toMatchObject({ name: 'Car insurance', targetDate: '2027-12-10' })
  })
})
