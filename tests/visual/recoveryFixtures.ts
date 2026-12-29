import type { StabilityRecovery } from '../../src/types'
import { stabilityRecoveryFixture } from './visualTestSupport'

// The money left this cycle: owed, but the first payment is next cycle, so nothing is due.
export const deferredRecovery = {
  ...stabilityRecoveryFixture,
  cycleKey: '2026-07',
  status: 'deferred',
  isDeferred: true,
  paymentThisCycle: 0,
  putBackThisCycle: 0,
  dueThisCycle: 0,
  paymentNextCycle: 200.59,
  estimatedCyclesLeft: 3,
  estimatedClearCycleKey: '2026-10',
  withdrawals: stabilityRecoveryFixture.withdrawals.map(withdrawal => ({
    ...withdrawal,
    originCycleKey: '2026-07',
    date: withdrawal.date.replace('2026-06', '2026-07'),
  })),
} satisfies StabilityRecovery

// This cycle's payment is already back, with more owed after it.
export const coveredRecovery = {
  ...stabilityRecoveryFixture,
  status: 'covered',
  putBackThisCycle: 260,
  dueThisCycle: 0,
  paymentNextCycle: 200.59,
  estimatedCyclesLeft: 3,
  estimatedClearCycleKey: '2026-10',
} satisfies StabilityRecovery
