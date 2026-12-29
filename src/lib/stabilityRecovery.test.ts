import { describe, expect, it } from 'vitest'
import {
  isRecoveryActive,
  buildStabilityPlanPoints,
  projectStabilityRecovery,
  projectStabilityReloadStatuses,
  replayStabilityReload,
  proposeTopUp,
  describeStabilityReloadMovements,
  stabilityReloadStatusLabel,
  type RecoveryBucketState,
} from './stabilityRecovery'
import type { StabilityRecovery, Transaction } from '@/types'

// A raw fold over described movements, with no FIFO discharge and no target clearing. Deliberately
// test-only: it is the right shape for asserting the per-movement description rules below and the
// wrong shape for any reported total, because a settled drawdown still contributes to it.
const summarize = (transactions: Transaction[]) =>
  describeStabilityReloadMovements(transactions).reduce(
    (accumulated, movement) => ({
      markedAmount: accumulated.markedAmount + (movement.marked ? Math.max(0, -movement.change) : 0),
      repaidAmount: accumulated.repaidAmount + movement.repayment,
    }),
    { markedAmount: 0, repaidAmount: 0 },
  )

const recovery = (overrides: Partial<StabilityRecovery> = {}): StabilityRecovery => ({
  isActive: true,
  markedTotal: 3000,
  target: 10000,
  currentBalance: 7000,
  outstandingShortfall: 3000,
  cycleKey: '2026-07',
  paymentThisCycle: 1000,
  putBackThisCycle: 0,
  dueThisCycle: 1000,
  paymentNextCycle: 1000,
  isDeferred: false,
  status: 'due',
  estimatedCyclesLeft: 3,
  withdrawals: [],
  repaidTotal: 0,
  essentialsCommitted: 0,
  rewardsCommitted: 0,
  suggestedDraws: [
    { bucket: 'Essentials', share: 0.588235 },
    { bucket: 'Growth', share: 0.294118 },
    { bucket: 'Rewards', share: 0.117647 },
  ],
  ...overrides,
})

const buckets = (overrides: Partial<Record<string, Partial<RecoveryBucketState>>> = {}): RecoveryBucketState[] => [
  { bucket: 'Essentials', alloc: 0.5, balance: 5000, committed: 0, ...overrides.Essentials },
  { bucket: 'Growth', alloc: 0.25, balance: 5000, committed: 0, ...overrides.Growth },
  { bucket: 'Rewards', alloc: 0.1, balance: 5000, committed: 0, ...overrides.Rewards },
]

const drawFor = (draws: { bucket: string; amount: number }[], bucket: string) =>
  draws.find(draw => draw.bucket === bucket)!.amount

const transaction = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-1',
  date: '2026-06-04',
  description: 'Movement',
  category: 'Other',
  ledgerCategory: 'Stability',
  amount: 0,
  ...overrides,
})

describe('isRecoveryActive', () => {
  it('is false when there is nothing to put back', () => {
    expect(isRecoveryActive(undefined)).toBe(false)
    expect(isRecoveryActive(recovery({ isActive: false }))).toBe(false)
    expect(isRecoveryActive(recovery({ outstandingShortfall: 0 }))).toBe(false)
  })

  it('is true for a fund below the point it once reached', () => {
    expect(isRecoveryActive(recovery())).toBe(true)
  })
})

describe('proposeTopUp', () => {
  it('offers nothing when the usual share already puts back everything owed', () => {
    expect(proposeTopUp(
      recovery({ outstandingShortfall: 100, dueThisCycle: 100 }), 1000, buckets(), 0.15
    )).toBeNull()
  })

  it('nets the usual Stability share out of both the suggestion and the ceiling', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 200, dueThisCycle: 200 }), 1000, buckets(), 0.15
    )!

    // 150 does not cover the 200 due, so the form does not claim it does.
    expect(offer.coveredBySalaryShare).toBe(0)
    expect(offer.requestedTopUp).toBe(50)
    expect(offer.maxTopUp).toBe(50)
    expect(offer.proposedTopUp).toBe(50)
  })

  it('says when the usual share covers this cycle while money is still owed', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 900, dueThisCycle: 100 }), 1000, buckets(), 0.15
    )!

    // The whole share, as the split preview shows it, not just the part the payment needed.
    expect(offer.coveredBySalaryShare).toBe(150)
    expect(offer.proposedTopUp).toBe(0)
    expect(offer.maxTopUp).toBe(750)
  })

  it('splits the draw across the three buckets in proportion', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 3000, dueThisCycle: 170 }), 1000, buckets()
    )!

    expect(offer.proposedTopUp).toBe(170)
    expect(offer.isReduced).toBe(false)
    expect(drawFor(offer.draws, 'Essentials')).toBe(100)
    expect(drawFor(offer.draws, 'Growth')).toBe(50)
    expect(drawFor(offer.draws, 'Rewards')).toBe(20)
  })

  it('hides the offer when the normal share actually reaches the target', () => {
    expect(proposeTopUp(
      recovery({ currentBalance: 9900, outstandingShortfall: 100, dueThisCycle: 100 }),
      1000,
      buckets(),
      0.15,
    )).toBeNull()
  })

  // The spread exists for real raids, so a big one must not default to being cleared at once just
  // because no bills happen to be recorded this cycle.
  it('floors the ceiling to the same cent as the server despite float error', () => {
    // 3000 * 0.14 is 420.00000000000006 in binary floating point; the server's decimals say 420.
    const offer = proposeTopUp(
      recovery({ currentBalance: 8000, outstandingShortfall: 500, dueThisCycle: 500 }),
      3000,
      buckets(),
      0.14,
    )!

    expect(offer.maxTopUp).toBe(80)
    expect(offer.proposedTopUp).toBe(80)
  })

  it('asks for the cent a salary share cannot post, and never for a fraction of one', () => {
    // 15% of 666.63 is 99.9945: the ledger posts 99.99, so one cent of the 100 is still owed.
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 100, dueThisCycle: 100 }), 666.63, buckets(), 0.15,
    )!
    expect(offer).toMatchObject({ requestedTopUp: 0.01, proposedTopUp: 0.01, maxTopUp: 0.01, isReduced: false })
  })

  it('keeps the per-cycle default on a big withdrawal but lets the user raise it', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 3000, dueThisCycle: 1000 }), 5000, buckets(), 0.15
    )!

    expect(offer.proposedTopUp).toBe(250)
    expect(offer.maxTopUp).toBe(2250)
  })

  it('never lets the ceiling exceed what the three buckets receive', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 3000, dueThisCycle: 1000 }), 100, buckets()
    )!

    expect(offer.maxTopUp).toBe(85)
  })

  it('reports a safe cap below the ceiling when money is already committed', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 3000, dueThisCycle: 1000 }),
      1000,
      buckets({ Essentials: { balance: 200, committed: 600 } })
    )!

    expect(offer.safeCap).toBe(170)
    expect(offer.maxTopUp).toBe(850)
    expect(offer.limitedBy).toBe('Essentials')
  })

  it('never draws more than the three buckets actually receive', () => {
    // 100 of income only sends 85 their way, however much the pace wants.
    const offer = proposeTopUp(recovery({ dueThisCycle: 1000 }), 100, buckets())!

    expect(offer.proposedTopUp).toBe(85)
  })

  it('holds the draw back so Essentials still covers its bills', () => {
    const offer = proposeTopUp(
      recovery({ dueThisCycle: 500 }),
      1000,
      buckets({ Essentials: { balance: 200, committed: 600 } })
    )!

    // 100 spare in Essentials at a 10/17 weight caps the whole draw at 170.
    expect(offer.proposedTopUp).toBe(170)
    expect(offer.isReduced).toBe(true)
    expect(offer.limitedBy).toBe('Essentials')
  })

  it('holds the draw back so savings goals still get their cycle', () => {
    const offer = proposeTopUp(
      recovery({ dueThisCycle: 500 }),
      1000,
      buckets({ Rewards: { balance: 0, committed: 90 } })
    )!

    expect(offer.proposedTopUp).toBe(85)
    expect(offer.limitedBy).toBe('Rewards')
  })

  it('offers nothing when every penny is already promised', () => {
    const offer = proposeTopUp(
      recovery({ dueThisCycle: 500 }),
      1000,
      buckets({ Essentials: { balance: 0, committed: 500 } })
    )!

    expect(offer.proposedTopUp).toBe(0)
    expect(offer.isReduced).toBe(true)
    expect(offer.draws).toEqual([])
  })

  it('rounds the offer down so a cap is never exceeded', () => {
    const offer = proposeTopUp(
      recovery({ dueThisCycle: 500 }),
      1000,
      buckets({ Essentials: { balance: 0, committed: 499.995 } })
    )!

    expect(offer.proposedTopUp).toBe(0)
  })

  it('ignores a bucket set to zero percent without dividing by zero', () => {
    const offer = proposeTopUp(recovery({ dueThisCycle: 200 }), 1000, [
      { bucket: 'Essentials', alloc: 0.6, balance: 1000, committed: 0 },
      { bucket: 'Growth', alloc: 0, balance: 1000, committed: 0 },
      { bucket: 'Rewards', alloc: 0.25, balance: 1000, committed: 0 },
    ])!

    expect(offer.proposedTopUp).toBe(200)
    expect(offer.draws.some(draw => draw.bucket === 'Growth')).toBe(false)
  })

  it('keeps the draws summing to the offer through rounding', () => {
    const offer = proposeTopUp(recovery({ dueThisCycle: 100.03 }), 1000, buckets())!

    const total = offer.draws.reduce((sum, draw) => sum + draw.amount, 0)
    expect(Math.abs(total - offer.proposedTopUp)).toBeLessThan(0.005)
  })

  it('offers nothing when there is no recovery or income', () => {
    expect(proposeTopUp(undefined, 1000, buckets())).toBeNull()
    expect(proposeTopUp(recovery({ isActive: false }), 1000, buckets())).toBeNull()
    expect(proposeTopUp(recovery(), 0, buckets())).toBeNull()
  })

  it('keeps an optional amount available after this cycle\'s pace is covered', () => {
    const offer = proposeTopUp(
      recovery({ outstandingShortfall: 600, dueThisCycle: 0, putBackThisCycle: 1000 }),
      1000,
      buckets(),
      0.15,
    )!

    expect(offer.proposedTopUp).toBe(0)
    expect(offer.maxTopUp).toBe(450)
    expect(offer.safeCap).toBe(450)
    expect(offer.draws).toEqual([])
  })
})

describe('stability reload projection', () => {
  it('reports what a queued put-back that reaches the target drops from the plan', () => {
    // Salary shares already brought the fund to 9500 without repaying anything; 500 put back reaches
    // the target, repays 500 and drops the other 2500.
    const putBack = transaction({ id: 'put-back', date: '2026-07-04', amount: 500, ledgerCategory: 'Stability' })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 9500,
        openingOutstanding: 3000,
        openingObligations: [
          { transactionId: 'raid', date: '2026-06-01', originalAmount: 3000, remainingAmount: 3000, repaymentCycles: 24 },
        ],
        clearedAtTargetThisCycle: 0,
      }),
      baseTransactions: [],
      projectedTransactions: [putBack],
      projectedBalance: 10000,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.isActive).toBe(false)
    expect(projected.clearedAtTargetThisCycle).toBe(2500)
  })

  it('starts this cycle\'s put-back over when a queued target change clears what is owed', () => {
    // 300 already went back this cycle. A queued lower target then contains the fund, which settles
    // everything and restarts the count, so a later queued withdrawal has had nothing put back yet.
    const putBack = transaction({ id: 'put-back', date: '2026-07-02', postedAt: '2026-07-02T09:00:00.000Z', amount: 300 })
    const withdrawal = transaction({ id: 'raid-2', date: '2026-07-05', postedAt: '2026-07-05T09:00:00.000Z', amount: -500 })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 7300,
        putBackThisCycle: 300,
        openingOutstanding: 3000,
        openingObligations: [
          { transactionId: 'raid', date: '2026-06-01', originalAmount: 3000, remainingAmount: 3000, repaymentCycles: 3 },
        ],
      }),
      baseTransactions: [putBack],
      projectedTransactions: [putBack, withdrawal],
      projectedBalance: 6800,
      planPoints: [
        { effectiveAt: '1970-01-01T00:00:00.000Z', target: 10000 },
        { effectiveAt: '2026-07-03T00:00:00.000Z', target: 7000 },
      ],
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.outstandingShortfall).toBe(500)
    expect(projected.putBackThisCycle).toBe(0)
  })

  it('keeps the server\'s cleared amount when nothing new is queued', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        isActive: false, outstandingShortfall: 0, markedTotal: 0, currentBalance: 10000,
        openingOutstanding: 0, openingObligations: [], clearedAtTargetThisCycle: 2625,
      }),
      baseTransactions: [],
      projectedTransactions: [],
      projectedBalance: 10000,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.clearedAtTargetThisCycle).toBe(2625)
  })

  it('drops a paid-off withdrawal\'s share without lending it to the next one', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 2700,
        openingOutstanding: 300,
        outstandingShortfall: 300,
        putBackThisCycle: 0,
        openingObligations: [
          { transactionId: 'older', date: '2026-01-04', originalAmount: 300, remainingAmount: 0, repaymentCycles: 6 },
          { transactionId: 'newer', date: '2026-02-04', originalAmount: 300, remainingAmount: 300, repaymentCycles: 3 },
        ],
      }),
      baseTransactions: [],
      projectedTransactions: [],
      projectedBalance: 2700,
      currentCycleKey: '2026-03',
      cycleDay: 1,
    })

    expect(projected.outstandingShortfall).toBe(300)
    expect(projected.dueThisCycle).toBe(100)
  })
  it('applies a pending put-back to this cycle\'s fixed payment, with no carry-over', () => {
    const repayment = transaction({
      id: 'repayment', date: '2027-01-18', amount: 25, ledgerCategory: 'Stability',
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 2640,
        openingOutstanding: 360,
        outstandingShortfall: 360,
        putBackThisCycle: 0,
        openingObligations: [
          { transactionId: 'first', date: '2026-11-04', originalAmount: 300, remainingAmount: 260, repaymentCycles: 3 },
          { transactionId: 'second', date: '2026-12-14', originalAmount: 100, remainingAmount: 100, repaymentCycles: 2 },
        ],
      }),
      baseTransactions: [],
      projectedTransactions: [repayment],
      projectedBalance: 2665,
      currentCycleKey: '2027-01',
      cycleDay: 1,
    })

    expect(projected).toMatchObject({
      outstandingShortfall: 335,
      paymentThisCycle: 150,
      putBackThisCycle: 25,
      dueThisCycle: 125,
    })
  })

  it('keeps the API quote and carry-over when the opening obligations are unavailable', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        markedTotal: 300,
        outstandingShortfall: 300,
        currentBalance: 7000,
        openingOutstanding: 300,
        putBackThisCycle: 0,
        paymentThisCycle: 100,
        dueThisCycle: 100,
      }),
      baseTransactions: [],
      projectedTransactions: [],
      projectedBalance: 7000,
      currentCycleKey: '2026-08',
    })

    expect(projected.paymentThisCycle).toBe(100)
    expect(projected.dueThisCycle).toBe(100)
  })

  it('asks for nothing on the fallback path while the drawdown cycle is still on screen', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        markedTotal: 300,
        outstandingShortfall: 300,
        currentBalance: 7000,
        openingOutstanding: 300,
        putBackThisCycle: 0,
        paymentThisCycle: 0,
        dueThisCycle: 0,
        isDeferred: true,
      }),
      baseTransactions: [],
      projectedTransactions: [],
      projectedBalance: 7000,
      currentCycleKey: '2026-07',
    })

    expect(projected.isDeferred).toBe(true)
    expect(projected.paymentThisCycle).toBe(0)
    expect(projected.dueThisCycle).toBe(0)
    expect(projected.outstandingShortfall).toBe(300)
  })

  it('uses the authoritative opening queue when deleting an inflow that preceded the drawdown', () => {
    const transfer = transaction({
      id: 'transfer', date: '2026-06-01', amount: 900,
      ledgerCategory: 'Transfer:Growth->Stability',
    })
    const drawdown = transaction({
      id: 'drawdown', date: '2026-06-02', amount: -300,
      ledgerCategory: 'Stability', stabilityReloadIntent: 'Required',
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 600,
        outstandingShortfall: 300,
        openingOutstanding: 0,
      }),
      baseTransactions: [transfer, drawdown],
      projectedTransactions: [drawdown],
      projectedBalance: -300,
    })

    expect(projected.outstandingShortfall).toBe(300)
  })

  it.each([
    ['a put-back', false],
    ['a balance correction', true],
  ])('starts a withdrawal taken after %s reached the target on its own next cycle', (_name, isAccountBalanceAdjustment) => {
    const filled = transaction({
      id: 'filled', date: '2026-04-01', amount: 600,
      ledgerCategory: isAccountBalanceAdjustment ? 'Stability' : 'Transfer:Growth->Stability',
      isAccountBalanceAdjustment,
    })
    const drawdown = transaction({
      id: 'w2', date: '2026-04-15', amount: -300,
      ledgerCategory: 'Stability', stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 3,
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 9400,
        markedTotal: 600,
        outstandingShortfall: 600,
        openingOutstanding: 600,
        cycleKey: '2026-04',
        openingObligations: [
          { transactionId: 'w1', date: '2026-03-10', originalAmount: 600, remainingAmount: 600, repaymentCycles: 3 },
        ],
      }),
      baseTransactions: [],
      projectedTransactions: [filled, drawdown],
      projectedBalance: 9700,
      currentCycleKey: '2026-04',
      cycleDay: 1,
    })

    expect(projected).toMatchObject({
      outstandingShortfall: 300,
      status: 'deferred',
      isDeferred: true,
      paymentThisCycle: 0,
      dueThisCycle: 0,
      paymentNextCycle: 100,
      estimatedCyclesLeft: 3,
    })
  })

  it('clears an inherited obligation when a lowered target already contains the fund', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        target: 5000,
        currentBalance: 9500,
        outstandingShortfall: 500,
        recoveryFromDate: '2026-06-01',
      }),
      baseTransactions: [],
      projectedTransactions: [],
      projectedBalance: 9500,
    })

    expect(projected.outstandingShortfall).toBe(0)
    expect(projected.isActive).toBe(false)
  })

  it('clamps an earlier repayment before applying a later marked drawdown', () => {
    const transfer = transaction({
      id: 'transfer',
      date: '2026-06-01',
      amount: 900,
      ledgerCategory: 'Transfer:Growth->Stability',
    })
    const drawdown = transaction({
      id: 'drawdown',
      date: '2026-06-02',
      amount: -300,
      ledgerCategory: 'Stability',
      stabilityReloadIntent: 'Required',
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        isActive: false,
        markedTotal: 0,
        currentBalance: 900,
        outstandingShortfall: 0,
        putBackThisCycle: 0,
      }),
      baseTransactions: [transfer],
      projectedTransactions: [transfer, drawdown],
      projectedBalance: 600,
    })

    expect(projected.outstandingShortfall).toBe(300)
    expect(projected.markedTotal).toBe(300)
    expect(projected.isActive).toBe(true)
  })

  it('does not add a settled carried drawdown to what is still asked back', () => {
    // The reported defect: 500 out and 400 back last cycle, then 300 out and 100 back this cycle.
    // The 100 settles the carried 500 outright, so only the 300 is still asked about.
    const drawdown = transaction({
      id: 'current-drawdown', date: '2026-07-04', amount: -300,
      ledgerCategory: 'Stability', stabilityReloadIntent: 'Required',
    })
    const repayment = transaction({
      id: 'current-repayment', date: '2026-07-20', amount: 100,
      ledgerCategory: 'Transfer:Growth->Stability',
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        markedTotal: 500,
        repaidTotal: 400,
        outstandingShortfall: 100,
        currentBalance: 1900,
        target: 10000,
        putBackThisCycle: 0,
        openingOutstanding: 100,
        openingOldestDate: '2026-06-04',
        openingObligations: [{
          transactionId: 'old-drawdown',
          originalAmount: 500,
          remainingAmount: 100,
          date: '2026-06-04',
        }],
      }),
      baseTransactions: [],
      projectedTransactions: [drawdown, repayment],
      projectedBalance: 1700,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.outstandingShortfall).toBe(300)
    expect(projected.markedTotal).toBe(300)
    expect(projected.repaidTotal).toBe(0)
    expect(projected.recoveryFromDate).toBe('2026-07-04')
  })

  it('keeps a carried drawdown only partly put back at its full original amount', () => {
    const repayment = transaction({
      id: 'current-repayment', date: '2026-07-20', amount: 200,
      ledgerCategory: 'Transfer:Growth->Stability',
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        markedTotal: 500,
        repaidTotal: 0,
        outstandingShortfall: 500,
        currentBalance: 500,
        target: 10000,
        putBackThisCycle: 0,
        openingOutstanding: 500,
        openingOldestDate: '2026-06-04',
        openingObligations: [{
          transactionId: 'old-drawdown',
          originalAmount: 500,
          remainingAmount: 500,
          date: '2026-06-04',
        }],
      }),
      baseTransactions: [],
      projectedTransactions: [repayment],
      projectedBalance: 700,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.markedTotal).toBe(500)
    expect(projected.repaidTotal).toBe(200)
    expect(projected.outstandingShortfall).toBe(300)
    expect(projected.recoveryFromDate).toBe('2026-06-04')
  })

  it('does not compound the reported total when a queued drawdown lands on a settled one', () => {
    // The optimistic path used to add this cycle's delta onto the server's figure, so a new drawdown
    // grew the ask by its own amount on top of a total that already counted settled drawdowns.
    const settled = transaction({
      id: 'settled', date: '2026-07-01', amount: -400,
      ledgerCategory: 'Stability', stabilityReloadIntent: 'Required',
    })
    const back = transaction({
      id: 'back', date: '2026-07-02', amount: 400,
      ledgerCategory: 'Transfer:Growth->Stability',
    })
    const queued = transaction({
      id: 'queued', date: '2026-07-10', amount: -250,
      ledgerCategory: 'Stability', stabilityReloadIntent: 'Required',
    })
    const base = recovery({
      markedTotal: 0, repaidTotal: 0, outstandingShortfall: 0, isActive: false,
      currentBalance: 2000, target: 10000, putBackThisCycle: 400, openingOutstanding: 0,
    })
    const projected = projectStabilityRecovery({
      recovery: base,
      baseTransactions: [settled, back],
      projectedTransactions: [settled, back, queued],
      projectedBalance: 1750,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.markedTotal).toBe(250)
    expect(projected.repaidTotal).toBe(0)
    expect(projected.outstandingShortfall).toBe(250)
    // Invariant: what is asked back less what has gone back is exactly what is owed.
    expect(projected.markedTotal - projected.repaidTotal).toBe(projected.outstandingShortfall)
  })

  it('keeps same-day withdrawals in the order they were carried', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        markedTotal: 180,
        repaidTotal: 0,
        outstandingShortfall: 180,
        openingOutstanding: 180,
        openingOldestDate: '2026-06-01',
        openingObligations: [
          { transactionId: 'z-first', originalAmount: 100, remainingAmount: 100, date: '2026-06-01' },
          { transactionId: 'a-second', originalAmount: 80, remainingAmount: 80, date: '2026-06-01' },
        ],
        target: 0,
        currentBalance: 0,
        putBackThisCycle: 0,
      }),
      baseTransactions: [],
      projectedTransactions: [transaction({
        id: 'repayment', date: '2026-07-05', amount: 120,
        ledgerCategory: 'Transfer:Growth->Stability',
      })],
      projectedBalance: 120,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    // Each gets its share for the cycle, 33.34 and 26.67, and the other 59.99 goes to the first.
    expect(projected.outstandingShortfall).toBe(60)
    expect(projected.withdrawals.map(item => [item.transactionId, item.remainingAmount])).toEqual([['z-first', 6.67], ['a-second', 53.33]])
  })

  it('falls back to the authoritative opening total when obligation detail is stale', () => {
    const projected = projectStabilityRecovery({
      recovery: recovery({
        markedTotal: 180,
        repaidTotal: 0,
        outstandingShortfall: 180,
        openingOutstanding: 180,
        openingOldestDate: '2026-06-01',
        openingObligations: [
          { transactionId: 'stale', originalAmount: 500, remainingAmount: 300, date: '2026-06-01' },
        ],
        target: 0,
        currentBalance: 0,
        putBackThisCycle: 0,
      }),
      baseTransactions: [],
      projectedTransactions: [transaction({
        id: 'repayment', date: '2026-07-05', amount: 50,
        ledgerCategory: 'Transfer:Growth->Stability',
      })],
      projectedBalance: 50,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })

    expect(projected.outstandingShortfall).toBe(130)
    expect(projected.markedTotal).toBe(130)
    expect(projected.repaidTotal).toBe(0)
  })

  it('resets the per-cycle repayment count when attainment is followed by a drawdown', () => {
    const result = replayStabilityReload(
      { outstanding: 0 },
      9000,
      10000,
      [
        { date: '2026-07-01', change: -500, repayment: 0, marked: true },
        { date: '2026-07-02', change: 1500, repayment: 500, marked: false },
        { date: '2026-07-03', change: -200, repayment: 0, marked: true },
      ],
    )

    expect(result.outstanding).toBe(200)
    expect(result.repaidThisRun).toBe(0)
  })

  // Mirrors StabilityReloadLedgerTests.Replay_DischargesACarriedObligationThatHasNoCarriedDate.
  // The queue used to be seeded only when a carried date came with the carried amount, so the
  // amount lived on in a separate running total that repayments debited while the queue had
  // nothing to discharge. Both replays must agree or the optimistic projection drifts from the
  // server the moment anything is queued.
  it('discharges a carried obligation that arrived without a date', () => {
    const movements = [
      { date: '2026-07-28', change: 148, repayment: 148, marked: false },
      { date: '2026-07-28', change: 900, repayment: 900, marked: false },
      { date: '2026-08-06', change: -70, repayment: 0, marked: true },
      { date: '2026-08-09', change: -125, repayment: 0, marked: true },
      { date: '2026-08-09', change: -676.77, repayment: 0, marked: true },
      { date: '2026-08-09', change: 520, repayment: 520, marked: false },
    ]

    const carried = replayStabilityReload({ outstanding: 1600.52 }, 5000, 10000, movements)
    expect(carried.outstanding).toBeCloseTo(904.29, 2)
    expect(carried.repaidThisRun).toBe(1568)
    expect(carried.oldestOutstandingDate).toBeUndefined()

    const fresh = replayStabilityReload({ outstanding: 0 }, 5000, 10000, movements)
    expect(fresh.outstanding).toBeCloseTo(351.77, 2)
    expect(fresh.repaidThisRun).toBe(520)
  })

  it('treats an unanswered drawdown as required and a spent-for-good row as unmarked', () => {
    const rows = [
      transaction({ id: 'required', amount: -500, stabilityReloadIntent: 'Unanswered' }),
      transaction({ id: 'spent', amount: -200, stabilityReloadIntent: 'NotRequired' }),
    ]
    expect(summarize(rows)).toEqual({ markedAmount: 500, repaidAmount: 0 })
  })

  it('lowers what is owed when a queued edit adds a top-up to a salary recorded before the withdrawal', () => {
    const salary = transaction({ id: 'salary', date: '2026-07-04', postedAt: '2026-07-04T02:00:00.000Z', amount: 2000, ledgerCategory: 'Income', stabilityRecoveryTopUpAmount: 0 })
    const share = transaction({ id: 'salary-split-Stability', date: '2026-07-04', postedAt: salary.postedAt, amount: 300, ledgerCategory: 'Transfer:Income->Stability' })
    const withdrawal = transaction({
      id: 'withdrawal', date: '2026-07-04', postedAt: '2026-07-04T03:00:00.000Z', amount: 1000,
      ledgerCategory: 'Transfer:Stability->Essentials', stabilityReloadIntent: 'Required',
    })
    const projected = projectStabilityRecovery({
      recovery: recovery({
        currentBalance: 4300, outstandingShortfall: 1000, openingOutstanding: 0, openingObligations: [],
        paymentThisCycle: 0, dueThisCycle: 0, isDeferred: true, status: 'deferred',
      }),
      baseTransactions: [salary, share, withdrawal],
      projectedTransactions: [{ ...salary, stabilityRecoveryTopUpAmount: 400 }, { ...share, amount: 700 }, withdrawal],
      projectedBalance: 4700,
      currentCycleKey: '2026-07',
      cycleDay: 1,
    })
    expect(projected).toMatchObject({ outstandingShortfall: 600, putBackThisCycle: 400, dueThisCycle: 0, status: 'deferred' })
  })

  it('counts the ordinary salary share as putting money back', () => {
    const salary = transaction({
      id: 'salary',
      amount: 4000,
      ledgerCategory: 'Income',
    })
    const child = transaction({
      id: 'salary-split-Stability',
      amount: 600,
      ledgerCategory: 'Transfer:Income->Stability',
    })
    expect(summarize([salary, child]).repaidAmount).toBe(600)
  })

  it('counts every inflow as repayment: salary share, transfers in and positive adjustments', () => {
    const salary = transaction({ id: 'salary', amount: 4000, ledgerCategory: 'Income' })
    const child = transaction({ id: 'salary-split-Stability', amount: 1100, ledgerCategory: 'Transfer:Income->Stability' })
    const transfer = transaction({ id: 'transfer', amount: 100, ledgerCategory: 'Transfer:Growth->Stability' })
    const adjustment = transaction({ id: 'adjustment', amount: 50, ledgerCategory: 'Stability' })
    expect(summarize([salary, child, transfer, adjustment]).repaidAmount).toBe(1250)
  })

  it('counts a balance correction upwards as put-back money, and one downwards as nothing', () => {
    const correction = (amount: number) => transaction({ id: 'balance-correction', amount, isAccountBalanceAdjustment: true })
    expect(summarize([correction(50)])).toEqual({ markedAmount: 0, repaidAmount: 50 })
    expect(summarize([correction(-50)])).toEqual({ markedAmount: 0, repaidAmount: 0 })
  })

  it('counts the whole salary share whatever extra top-up was saved on the income', () => {
    const salary = transaction({
      id: 'salary', amount: 4000, ledgerCategory: 'Income', stabilityRecoveryTopUpAmount: 30,
    })
    const child = transaction({ id: 'salary-split-Stability', amount: 600, ledgerCategory: 'Transfer:Income->Stability' })

    expect(summarize([salary, child]).repaidAmount).toBe(600)
  })

  it('puts a withdrawal back from the ordinary salary share below the target', () => {
    const currentRecovery = recovery({ markedTotal: 500, currentBalance: 5500, outstandingShortfall: 500 })
    const salary = transaction({ id: 'salary', amount: 5333.33, ledgerCategory: 'Income' })
    const child = transaction({ id: 'salary-split-Stability', amount: 600, ledgerCategory: 'Transfer:Income->Stability' })
    const projected = projectStabilityRecovery({
      recovery: currentRecovery,
      baseTransactions: [],
      projectedTransactions: [salary, child],
      projectedBalance: 6100,
    })
    expect(projected.outstandingShortfall).toBe(0)
  })

  it('clears the marked obligation when the target is reached', () => {
    const currentRecovery = recovery({ markedTotal: 500, currentBalance: 9500, outstandingShortfall: 500 })
    const salary = transaction({ id: 'salary', amount: 2000, ledgerCategory: 'Income' })
    const child = transaction({ id: 'salary-split-Stability', amount: 500, ledgerCategory: 'Transfer:Income->Stability' })
    const projected = projectStabilityRecovery({
      recovery: currentRecovery,
      baseTransactions: [],
      projectedTransactions: [salary, child],
      projectedBalance: 10000,
    })
    expect(projected.outstandingShortfall).toBe(0)
    expect(projected.isActive).toBe(false)
  })

  it('derives outstanding, partial, complete, and spent-for-good row labels', () => {
    const rows = [
      transaction({ id: 'first', amount: -100, stabilityReloadIntent: 'Required' }),
      transaction({ id: 'second', amount: -80, stabilityReloadIntent: 'Required', date: '2026-06-05' }),
      transaction({ id: 'spent', amount: -20, stabilityReloadIntent: 'NotRequired', date: '2026-06-06' }),
      transaction({ id: 'pay', amount: 50, ledgerCategory: 'Transfer:Growth->Stability', date: '2026-06-07' }),
    ]
    const projected = projectStabilityReloadStatuses({
      recovery: recovery({
        currentBalance: 0,
        openingOutstanding: 0,
        outstandingShortfall: 180,
      }),
      baseTransactions: [],
      projectedTransactions: rows,
      projectedBalance: -150,
    })

    expect(projected.find(row => row.id === 'first')?.stabilityReloadStatus).toBe('PartlyRepaid')
    expect(projected.find(row => row.id === 'second')?.stabilityReloadStatus).toBe('Outstanding')
    expect(projected.find(row => row.id === 'spent')?.stabilityReloadStatus).toBe('NotRequired')
    expect(stabilityReloadStatusLabel('Complete', 'Required')).toBe('Put back complete')
    expect(stabilityReloadStatusLabel('PartlyRepaid', 'Required')).toBe('Partly put back')
    expect(stabilityReloadStatusLabel('Outstanding', 'Unanswered')).toBe('Put back')
    expect(stabilityReloadStatusLabel('NotRequired', 'NotRequired')).toBe('Spent for good')
  })

  it('does not resurrect a completed row when a pending target increase is replayed', () => {
    const points = buildStabilityPlanPoints(1000, 0.15, [{
      createdAt: Date.parse('2026-06-04T12:00:00.000Z'),
      payload: { targetStabilityFund: 2000 },
    }])
    const row = transaction({
      id: 'old-drawdown',
      date: '2026-06-01',
      postedAt: '2026-06-01T08:00:00.000Z',
      amount: -100,
      stabilityReloadIntent: 'Required',
    })
    const complete = projectStabilityReloadStatuses({
      recovery: recovery({ target: 1000, currentBalance: 900, outstandingShortfall: 100, openingOutstanding: 0 }),
      baseTransactions: [],
      projectedTransactions: [row, transaction({
        id: 'refill',
        date: '2026-06-02',
        postedAt: '2026-06-02T08:00:00.000Z',
        amount: 200,
        ledgerCategory: 'Transfer:Growth->Stability',
      })],
      projectedBalance: 1000,
      planPoints: points,
    })
    expect(complete.find(item => item.id === 'old-drawdown')?.stabilityReloadStatus).toBe('Complete')
  })

  it('replays a synced mid-cycle target raise from the server timeline, not the cycle-end target', () => {
    // Target 1000 until Jun 4, then 2000 (already synced). 150 on Jun 2 filled the fund to the old
    // target, clearing all 200 owed since May.
    const serverPoints = [
      { effectiveAt: '1970-01-01T00:00:00.000Z', target: 1000 },
      { effectiveAt: '2026-06-04T09:00:00.000Z', target: 2000 },
    ]
    const refill = transaction({
      id: 'refill', date: '2026-06-02', postedAt: '2026-06-02T08:00:00.000Z', amount: 150, ledgerCategory: 'Stability',
    })
    const movements = describeStabilityReloadMovements([refill])
    const opening = { outstanding: 200, obligations: [{ transactionId: 'may', originalAmount: 200, remainingAmount: 200, date: '2026-05-20' }] }

    const withTimeline = replayStabilityReload(opening, 900, 2000, movements,
      buildStabilityPlanPoints(2000, 0.15, [], serverPoints))
    const cycleEndOnly = replayStabilityReload(opening, 900, 2000, movements,
      buildStabilityPlanPoints(2000, 0.15, []))

    expect(withTimeline.outstanding).toBe(0)
    expect(cycleEndOnly.outstanding).toBe(50)
  })

  // Interest on a commitment funded from Stability is set aside for that commitment as it lands.
  it('raises the fund for commitment interest but repays nothing with it', () => {
    const interest = transaction({
      id: 'goal-interest-7-op-1', date: '2026-06-02', postedAt: '2026-06-02T08:00:00.000Z', amount: 12.5,
      ledgerCategory: 'Stability', isAccountBalanceAdjustment: true,
    })

    expect(describeStabilityReloadMovements([interest])).toMatchObject([{ change: 12.5, repayment: 0, marked: false }])
    expect(describeStabilityReloadMovements([interest])[0].correction).toBeUndefined()
  })

  it('keeps an anonymous carry the obligation detail does not account for, like the server', () => {
    const result = replayStabilityReload(
      {
        outstanding: 500,
        oldestOutstandingDate: '2026-05-02',
        obligations: [{ transactionId: 'd', originalAmount: 200, remainingAmount: 200, date: '2026-06-03' }],
      },
      0,
      10000,
      [{ date: '2026-07-01', change: 350, repayment: 350, marked: false }],
    )
    expect(result.outstanding).toBe(150)
    expect(result.obligations.find(item => item.transactionId === 'd')?.remainingAmount).toBe(150)
  })

  it('retains carried obligation date as oldest outstanding date', () => {
    const result = replayStabilityReload(
      {
        outstanding: 300,
        oldestOutstandingDate: '2026-06-15',
        obligations: [{ transactionId: 'tx-carried', originalAmount: 300, remainingAmount: 300, date: '2026-06-15' }],
      },
      1000,
      2000,
      [],
    )
    expect(result.outstanding).toBe(300)
    expect(result.oldestOutstandingDate).toBe('2026-06-15')
    expect(result.obligations[0].date).toBe('2026-06-15')
  })

  it('does not skip plan revisions for backdated movements', () => {
    const planPoints = [
      { effectiveAt: '2026-07-01T00:00:00.000Z', target: 10000 },
      { effectiveAt: '2026-07-10T00:00:00.000Z', target: 5000 },
    ]
    const movements = [
      { date: '2026-07-02', postedAt: '2026-07-12T00:00:00.000Z', change: -500, repayment: 0, marked: true, id: 'backdated' },
      { date: '2026-07-06', postedAt: '2026-07-05T00:00:00.000Z', change: 1500, repayment: 0, marked: false, id: 'deposit' },
    ]
    const result = replayStabilityReload(
      { outstanding: 0 },
      4000,
      10000,
      movements,
      planPoints,
    )
    expect(result.outstanding).toBe(0)
  })
})
