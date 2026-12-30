import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavingsGoal, Transaction } from '../types'
import { completeGoal, contributeToGoal, describeCompleteGoal, fundGoalsForCycle, recordInterestOnGoal } from './savingsGoalActions'
import { completeSavingsGoal, contributeToSavingsGoal, fetchSavingsGoals, fundSavingsGoalsForCycle, recordSavingsGoalInterest, undoSavingsGoalsCycleFunding } from '../lib/api/savingsGoals'
import { deleteTransaction } from '../lib/api/transactions'

vi.mock('../lib/api/savingsGoals', () => ({
  completeSavingsGoal: vi.fn(),
  contributeToSavingsGoal: vi.fn(),
  fetchSavingsGoals: vi.fn(),
  fundSavingsGoalsForCycle: vi.fn(),
  recordSavingsGoalInterest: vi.fn(),
  undoSavingsGoalsCycleFunding: vi.fn(),
}))

vi.mock('../lib/api/transactions', () => ({
  deleteTransaction: vi.fn(),
}))

const goal: SavingsGoal = {
  id: 7,
  name: 'Car service',
  fundingBucket: 'Rewards',
  targetAmount: 1200,
  earmarkedAmount: 0,
  targetDate: '2026-12-20',
  priority: 'Medium',
  status: 'active',
  isRecurring: true,
  recurrenceMonths: 3,
  cycleFundedAmount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const transaction: Transaction = {
  id: 'savings-goal-completion-7-test',
  date: '2026-08-01',
  description: 'Completed commitment: Car service',
  category: 'Other',
  ledgerCategory: 'Rewards',
  amount: -1200,
  savingsGoalId: 7,
}

describe('completeGoal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(completeSavingsGoal).mockResolvedValue({ goal, transaction })
    vi.mocked(deleteTransaction).mockResolvedValue(undefined)
  })

  it('refreshes the ledger and exposes a working completion undo', async () => {
    const commitGoal = vi.fn()
    const refreshAll = vi.fn().mockResolvedValue(undefined)
    const showToast = vi.fn()
    const removePendingLedgerTransaction = vi.fn()

    await completeGoal({
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal,
      getGoalName: id => id === goal.id ? goal.name : undefined,
      getGoal: id => id === goal.id ? goal : undefined,
      removePendingLedgerTransaction,
      refreshAll,
      showToast,
    }, goal.id)

    expect(commitGoal).toHaveBeenCalledWith(goal)
    expect(refreshAll).toHaveBeenCalledOnce()
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('"Car service" was rolled forward.'),
      'Savings Goal Rolled Forward',
      'success',
      expect.objectContaining({ label: 'Undo' }),
    )
    const action = showToast.mock.calls[0]?.[3]
    expect(action?.label).toBe('Undo')

    action?.onAction()
    await vi.waitFor(() => expect(deleteTransaction).toHaveBeenCalledWith(transaction.id))
    await vi.waitFor(() => expect(refreshAll).toHaveBeenCalledTimes(2))
    expect(removePendingLedgerTransaction).toHaveBeenCalledWith(transaction.id)
    expect(commitGoal).toHaveBeenLastCalledWith(goal)
    expect(showToast).toHaveBeenLastCalledWith(
      'The change to "Car service" was undone.',
      'Undo successful',
      'success',
    )
  })

  it('projects the completion transaction and marks both records as syncing before the POST resolves', async () => {
    const committedGoal = { ...goal, earmarkedAmount: 1200 }
    const committedTransaction = { ...transaction, amount: -1200 }
    vi.mocked(completeSavingsGoal).mockResolvedValue({ goal: committedGoal, transaction: committedTransaction })
    const commitGoal = vi.fn()
    const refreshAll = vi.fn().mockResolvedValue(undefined)
    const showToast = vi.fn()
    const beginDirectSync = vi.fn()
    const endDirectSync = vi.fn()
    const addPendingLedgerTransaction = vi.fn()
    const replacePendingLedgerTransaction = vi.fn()
    const removePendingLedgerTransaction = vi.fn()
    const setDeletingTransactionId = vi.fn()

    await completeGoal({
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal,
      getGoalName: id => id === goal.id ? goal.name : undefined,
      getGoal: id => id === goal.id ? committedGoal : undefined,
      beginDirectSync,
      endDirectSync,
      getActiveGoalIds: () => [goal.id],
      addPendingLedgerTransaction,
      replacePendingLedgerTransaction,
      removePendingLedgerTransaction,
      setDeletingTransactionId,
      refreshAll,
      showToast,
    }, goal.id)

    const pending = addPendingLedgerTransaction.mock.calls[0]?.[0]
    expect(pending).toMatchObject({
      description: 'Completed commitment: Car service',
      ledgerCategory: 'Rewards',
      amount: -1200,
      savingsGoalId: goal.id,
      stabilityReloadIntent: 'NotRequired',
      isPendingSync: true,
    })
    expect(beginDirectSync).toHaveBeenCalledWith([String(goal.id), pending.id])
    expect(replacePendingLedgerTransaction).toHaveBeenCalledWith(pending.id, committedTransaction)
    expect(removePendingLedgerTransaction).toHaveBeenCalledWith(committedTransaction.id)
    expect(endDirectSync).toHaveBeenCalledWith([String(goal.id), pending.id])

    const action = showToast.mock.calls[0]?.[3]
    action?.onAction()
    await vi.waitFor(() => expect(deleteTransaction).toHaveBeenCalledWith(committedTransaction.id))
    expect(setDeletingTransactionId).toHaveBeenCalledWith(committedTransaction.id)
    await vi.waitFor(() => expect(setDeletingTransactionId).toHaveBeenLastCalledWith(null))
  })

  it('keeps the projected ledger row active until completion responds', async () => {
    const committedGoal = { ...goal, earmarkedAmount: 1200 }
    const committedTransaction = { ...transaction, amount: -1200 }
    let resolveCompletion: (value: { goal: SavingsGoal; transaction: Transaction }) => void = () => undefined
    vi.mocked(completeSavingsGoal).mockReturnValue(new Promise(resolve => {
      resolveCompletion = resolve
    }))

    const beginDirectSync = vi.fn()
    const endDirectSync = vi.fn()
    const addPendingLedgerTransaction = vi.fn()
    const refreshAll = vi.fn().mockResolvedValue(undefined)
    const showToast = vi.fn()
    const request = completeGoal({
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal: vi.fn(),
      getGoalName: () => goal.name,
      getGoal: () => committedGoal,
      beginDirectSync,
      endDirectSync,
      addPendingLedgerTransaction,
      replacePendingLedgerTransaction: vi.fn(),
      removePendingLedgerTransaction: vi.fn(),
      refreshAll,
      showToast,
    }, goal.id)

    await vi.waitFor(() => expect(addPendingLedgerTransaction).toHaveBeenCalledOnce())
    const pending = addPendingLedgerTransaction.mock.calls[0]?.[0]
    expect(pending).toMatchObject({ isPendingSync: true, savingsGoalId: goal.id, amount: -1200 })
    expect(beginDirectSync).toHaveBeenCalledWith([String(goal.id), pending.id])
    expect(endDirectSync).not.toHaveBeenCalled()

    resolveCompletion({ goal: committedGoal, transaction: committedTransaction })
    await request
    expect(endDirectSync).toHaveBeenCalledWith([String(goal.id), pending.id])
  })
})

describe('fundGoalsForCycle', () => {
  it('reports the available balance without claiming every commitment is funded when nothing was granted', async () => {
    vi.mocked(fundSavingsGoalsForCycle).mockResolvedValue({
      goals: [goal], totalGranted: 0, freeToSpend: 0,
    })
    const showToast = vi.fn()
    await fundGoalsForCycle({
      currency: 'MYR', commitGoals: vi.fn(), commitGoal: vi.fn(), getGoalName: vi.fn(),
      refreshAll: vi.fn().mockResolvedValue(undefined), showToast,
    })
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining('0.00 remains free in Rewards'), 'Nothing set aside', 'info')
  })

  it('funds Rewards commitments through the authoritative funding request', async () => {
    const committedGoals = [{ ...goal, earmarkedAmount: 100 }]
    vi.mocked(fundSavingsGoalsForCycle).mockResolvedValue({
      goals: committedGoals,
      totalGranted: 100,
      freeToSpend: 50,
    })
    const commitGoals = vi.fn()
    const showToast = vi.fn()

    await fundGoalsForCycle({
      currency: 'MYR',
      commitGoals,
      commitGoal: vi.fn(),
      getGoalName: vi.fn(),
      refreshAll: vi.fn().mockResolvedValue(undefined),
      showToast,
    })

    expect(fundSavingsGoalsForCycle).toHaveBeenCalledWith('Rewards')
    expect(commitGoals).toHaveBeenCalledWith(committedGoals)
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('remains free in Rewards'),
      expect.any(String),
      expect.any(String),
    )
  })

  it('offers server-authoritative Undo when funding returns an action id', async () => {
    const fundedGoals = [{ ...goal, earmarkedAmount: 100 }]
    vi.mocked(fundSavingsGoalsForCycle).mockResolvedValue({
      actionId: 'fund-action-1',
      goals: fundedGoals,
      totalGranted: 100,
      freeToSpend: 50,
    })
    vi.mocked(undoSavingsGoalsCycleFunding).mockResolvedValue([goal])
    const commitGoals = vi.fn()
    const showToast = vi.fn()

    await fundGoalsForCycle({
      currency: 'MYR',
      commitGoals,
      commitGoal: vi.fn(),
      getGoalName: vi.fn(),
      refreshAll: vi.fn().mockResolvedValue(undefined),
      showToast,
    })

    const undo = showToast.mock.calls[0][3]
    expect(undo?.label).toBe('Undo')
    undo.onAction()
    await vi.waitFor(() => expect(undoSavingsGoalsCycleFunding).toHaveBeenCalledWith('fund-action-1'))
    expect(commitGoals).toHaveBeenLastCalledWith([goal])
  })
})


describe('recordInterestOnGoal', () => {
  it('returns null and shows the online-only message when offline without calling the API', async () => {
    vi.stubGlobal('navigator', { onLine: false })
    const showToast = vi.fn()
    const deps = {
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal: vi.fn(),
      getGoalName: () => 'Car service',
      refreshAll: vi.fn(),
      showToast,
    }

    const result = await recordInterestOnGoal(deps, 7, 50, 'acc-1', 'op-test')

    expect(result).toBeNull()
    expect(recordSavingsGoalInterest).not.toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith(
      'Recording interest needs a live connection so your account balance can be updated.',
      'Available online only',
      'warning',
    )
    vi.unstubAllGlobals()
  })

  it('returns the rejection message when the API rejects', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    vi.mocked(recordSavingsGoalInterest).mockRejectedValueOnce(
      new Error('Only RM 20 of room is left before the target. Raise the target first.'),
    )
    const deps = {
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal: vi.fn(),
      getGoalName: () => 'Car service',
      refreshAll: vi.fn(),
      showToast: vi.fn(),
    }

    const result = await recordInterestOnGoal(deps, 7, 50, 'acc-1', 'op-test')

    expect(result).toBe('Only RM 20 of room is left before the target. Raise the target first.')
    vi.unstubAllGlobals()
  })

  it('raises the commitment only once the account it was credited to has refreshed', async () => {
    vi.stubGlobal('navigator', { onLine: true })
    const updatedGoal = { ...goal, earmarkedAmount: 50 }
    vi.mocked(recordSavingsGoalInterest).mockResolvedValueOnce(updatedGoal)
    const order: string[] = []
    const commitGoal = vi.fn(() => { order.push('commit') })
    const refreshAll = vi.fn(async () => { order.push('refresh') })
    const showToast = vi.fn()
    const deps = {
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal,
      getGoalName: () => 'Car service',
      refreshAll,
      showToast,
    }

    const result = await recordInterestOnGoal(deps, 7, 50, 'acc-1', 'op-test')

    expect(result).toBeNull()
    expect(recordSavingsGoalInterest).toHaveBeenCalledWith(7, 50, 'acc-1', 'op-test')
    expect(commitGoal).toHaveBeenCalledWith(updatedGoal)
    expect(order).toEqual(['refresh', 'commit'])
    expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('50'),
      'Interest recorded',
      'success',
    )
    vi.unstubAllGlobals()
  })
})

describe('completeGoal financial date', () => {
  it('dates the optimistic completion row on the financial day, not the UTC day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 00:30 on 2 August in Kuala Lumpur is still 1 August in UTC.
    vi.setSystemTime(new Date('2026-08-01T16:30:00Z'))
    vi.mocked(completeSavingsGoal).mockResolvedValue({ goal, transaction })
    const addPendingLedgerTransaction = vi.fn()
    try {
      await completeGoal({
        currency: 'MYR',
        commitGoals: vi.fn(),
        commitGoal: vi.fn(),
        getGoalName: () => goal.name,
        getGoal: () => ({ ...goal, earmarkedAmount: 1200 }),
        addPendingLedgerTransaction,
        refreshAll: vi.fn().mockResolvedValue(undefined),
        showToast: vi.fn(),
      }, goal.id, 'acct-1')
    } finally {
      vi.useRealTimers()
    }

    expect(addPendingLedgerTransaction.mock.calls[0]?.[0]).toMatchObject({ date: '2026-08-02' })
  })
})

describe('contributeToGoal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(fetchSavingsGoals).mockResolvedValue([goal])
  })

  it('reports and undoes the amount the server applied, not the amount requested', async () => {
    // The goal needed only 100 more, so the server clamped a 900 top-up to 100.
    vi.mocked(contributeToSavingsGoal).mockResolvedValue({ goal: { ...goal, earmarkedAmount: 1200 }, appliedAmount: 100, appliedCycleFunding: 40 })
    const showToast = vi.fn()

    await contributeToGoal({
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal: vi.fn(),
      getGoalName: () => goal.name,
      getGoal: () => goal,
      refreshAll: vi.fn().mockResolvedValue(undefined),
      showToast,
    }, goal.id, 900)

    // The amount on screen goes with the request, so a retry after a lost answer cannot move it twice.
    expect(contributeToSavingsGoal).toHaveBeenCalledWith(goal.id, 900, { expectedEarmarkedAmount: 0 })
    expect(showToast.mock.calls[0]?.[0]).toContain('100.00')
    expect(showToast.mock.calls[0]?.[0]).not.toContain('900.00')
    showToast.mock.calls[0]?.[3]?.onAction()
    await vi.waitFor(() => expect(contributeToSavingsGoal).toHaveBeenLastCalledWith(goal.id, -100, { cycleFundingChange: -40 }))
  })

  it('shows the move that went through even when the page cannot refresh afterwards', async () => {
    const moved = { ...goal, earmarkedAmount: 50 }
    vi.mocked(contributeToSavingsGoal).mockResolvedValue({ goal: moved, appliedAmount: 50 })
    vi.mocked(fetchSavingsGoals).mockRejectedValue(new Error('offline'))
    const commitGoal = vi.fn()

    const error = await contributeToGoal({
      currency: 'MYR', commitGoals: vi.fn(), commitGoal, getGoalName: () => goal.name, getGoal: () => goal,
      refreshAll: vi.fn().mockResolvedValue(undefined), showToast: vi.fn(),
    }, goal.id, 50)

    expect(error).toBeNull()
    expect(commitGoal).toHaveBeenCalledWith(moved)
  })

  it('shows what the server holds when it refuses a move from a stale page', async () => {
    const current = { ...goal, earmarkedAmount: 300 }
    vi.mocked(contributeToSavingsGoal).mockRejectedValue(Object.assign(new Error('Car service has changed. Check it and try again.'), { status: 409 }))
    vi.mocked(fetchSavingsGoals).mockResolvedValue([current])
    const commitGoals = vi.fn()

    const error = await contributeToGoal({
      currency: 'MYR', commitGoals, commitGoal: vi.fn(), getGoalName: () => goal.name, getGoal: () => goal,
      refreshAll: vi.fn(), showToast: vi.fn(),
    }, goal.id, 50)

    expect(error).toBe('Car service has changed. Check it and try again.')
    expect(commitGoals).toHaveBeenCalledWith([current])
  })

  it('offers no Undo when the server moved nothing', async () => {
    vi.mocked(contributeToSavingsGoal).mockResolvedValue({ goal, appliedAmount: 0 })
    const showToast = vi.fn()

    await contributeToGoal({
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal: vi.fn(),
      getGoalName: () => goal.name,
      refreshAll: vi.fn().mockResolvedValue(undefined),
      showToast,
    }, goal.id, 50)

    expect(showToast.mock.calls[0]?.[3]).toBeUndefined()
  })
})

describe('undoing a contribution', () => {
  it('does not claim a move back when the goal had nothing left to give', async () => {
    vi.mocked(contributeToSavingsGoal)
      .mockResolvedValueOnce({ goal: { ...goal, earmarkedAmount: 50 }, appliedAmount: 50 })
      .mockResolvedValueOnce({ goal, appliedAmount: 0 })
    const showToast = vi.fn()
    await contributeToGoal({
      currency: 'MYR',
      commitGoals: vi.fn(),
      commitGoal: vi.fn(),
      getGoalName: () => goal.name,
      refreshAll: vi.fn().mockResolvedValue(undefined),
      showToast,
    }, goal.id, 50)

    showToast.mock.calls[0][3].onAction()

    await vi.waitFor(() => expect(showToast).toHaveBeenCalledTimes(2))
    expect(showToast).toHaveBeenLastCalledWith('Nothing was left to move back: this goal has changed since.', 'No change', 'info')
  })
})

describe('describeCompleteGoal', () => {
  it('names the real next deadline, past any missed rounds', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-20T04:00:00Z'))
    try {
      const message = describeCompleteGoal({
        ...goal, isRecurring: true, recurrenceMonths: 1, targetDate: '2026-06-30', recurrenceDayOfMonth: 31, earmarkedAmount: 100,
      }, 'MYR').message
      expect(message).toContain('The next one is due Aug 31, 2026;')
    } finally {
      vi.useRealTimers()
    }
  })
})
