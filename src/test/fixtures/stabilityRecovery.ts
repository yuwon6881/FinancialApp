import type { StabilityIouWithdrawal, StabilityRecovery } from '../../types'

/** A recovery block with nothing owed; tests override only the figures they are about. */
export const stabilityRecoveryFixture = (overrides: Partial<StabilityRecovery> = {}): StabilityRecovery => ({
  isActive: false,
  markedTotal: 0,
  target: 10000,
  currentBalance: 10000,
  outstandingShortfall: 0,
  cycleKey: '2026-07',
  paymentThisCycle: 0,
  putBackThisCycle: 0,
  dueThisCycle: 0,
  paymentNextCycle: 0,
  isDeferred: false,
  status: 'clear',
  estimatedCyclesLeft: 0,
  withdrawals: [],
  repaidTotal: 0,
  essentialsCommitted: 0,
  rewardsCommitted: 0,
  suggestedDraws: [],
  ...overrides,
})

export const stabilityWithdrawalFixture = (overrides: Partial<StabilityIouWithdrawal> = {}): StabilityIouWithdrawal => ({
  transactionId: 'tx-1',
  date: '2026-06-10',
  description: 'Car repair',
  originCycleKey: '2026-06',
  originalAmount: 900,
  remainingAtStart: 900,
  remainingAmount: 900,
  repaymentCycles: 3,
  share: 300,
  ...overrides,
})
