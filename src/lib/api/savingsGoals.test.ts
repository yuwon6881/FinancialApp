import { afterEach, describe, expect, it, vi } from 'vitest'
import { addSavingsGoal, fundSavingsGoalsForCycle, recordSavingsGoalInterest, restoreDeletedSavingsGoal, undoSavingsGoalsCycleFunding, updateSavingsGoal } from './savingsGoals'
import { deobfuscateAmount } from './amounts'

describe('savings-goal API contract', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('funds the Rewards pool through the authoritative fund action', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        actionId: 'fund-action-1',
        goals: [],
        totalGranted: 0,
        freeToSpend: 125,
        rewardsFreeToSpend: 125,
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await fundSavingsGoalsForCycle('Rewards')

    expect(String(fetchMock.mock.calls[0][0])).toContain('/savings-goals/fund')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ fundingBucket: 'Rewards' })
    expect(result.actionId).toBe('fund-action-1')
    expect(result.freeToSpend).toBe(deobfuscateAmount(125))
  })

  it('obfuscates every amount in a restore, including the cycle funded tally', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ id: 7, name: 'Trip', targetAmount: '0', earmarkedAmount: '0', cycleFundedAmount: '0' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await restoreDeletedSavingsGoal({
      id: 7, name: 'Trip', fundingBucket: 'Rewards', targetAmount: 900, earmarkedAmount: 300, cycleFundedAmount: 125,
      targetDate: '2026-12-01', priority: 'Medium', status: 'active', isRecurring: false, recurrenceMonths: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    }, 'op-1')

    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(typeof body.cycleFundedAmount).toBe('string')
    expect(deobfuscateAmount(body.cycleFundedAmount)).toBe(125)
  })

  it('never sends the number this device gave a commitment that was not saved yet', async () => {
    const goal = {
      id: 1_798_655_687_047_123, name: 'Trip', fundingBucket: 'Rewards', targetAmount: 900, earmarkedAmount: 0, cycleFundedAmount: 0,
      targetDate: '2026-12-01', priority: 'Medium', status: 'active', isRecurring: false, recurrenceMonths: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
    } as const
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true, status: 200, headers: { get: () => null },
      json: async () => ({ id: 7, name: 'Trip', targetAmount: '0', earmarkedAmount: '0', cycleFundedAmount: '0' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await addSavingsGoal(goal, 'op-1')
    await restoreDeletedSavingsGoal(goal, 'op-2')
    await updateSavingsGoal(7, { ...goal, targetAmount: 950 }, goal)

    const [added, restored, edited] = fetchMock.mock.calls.map(call => JSON.parse(String(call[1].body)))
    expect(added).not.toHaveProperty('id')
    expect(restored).not.toHaveProperty('id')
    expect([edited.id, edited.seen.id]).toEqual([7, 7])
  })

  it('uses the server rollback route for a funding action', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ actionId: 'fund/action', goals: [] }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await undoSavingsGoalsCycleFunding('fund/action')

    expect(String(fetchMock.mock.calls[0][0])).toContain('/savings-goals/fund/fund%2Faction/undo')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
  })

  it('posts interest records to the goal interest route with obfuscated wire amount and operation details', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        id: 7,
        name: 'Car service',
        targetAmount: 'target',
        earmarkedAmount: 'earmark',
        targetDate: '2026-12-20',
        priority: 'Medium',
        status: 'active',
        isRecurring: true,
        recurrenceMonths: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await recordSavingsGoalInterest(7, 50, 'acc-savings-1', 'op-interest-xyz')

    expect(String(fetchMock.mock.calls[0][0])).toContain('/savings-goals/7/interest')
    expect(fetchMock.mock.calls[0][1].method).toBe('POST')
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(body.accountId).toBe('acc-savings-1')
    expect(body.operationId).toBe('op-interest-xyz')
    expect(typeof body.amount).toBe('string')
    expect(body.amount).not.toBe(50)
  })
})
