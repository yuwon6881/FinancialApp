import type { CashFlowForecast, ForecastBucketAmounts, ForecastCycle, ForecastLine, SavingsGoal } from '../../src/types'

const goal = (over: Partial<SavingsGoal> & Pick<SavingsGoal, 'id' | 'name'>): SavingsGoal => ({
  fundingBucket: 'Rewards', targetAmount: 500, earmarkedAmount: 0, targetDate: '2026-12-15', priority: 'Medium', status: 'active',
  isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '2026-01-01T00:00:00.000Z', ...over,
})

/** Commitments across two buckets in every state a row can be in, with one finished. */
export const planGoals: SavingsGoal[] = [
  goal({ id: 41, name: 'Car Maintenance', targetAmount: 1200, earmarkedAmount: 520, cycleFundedKey: '2026-07', cycleFundedAmount: 40, isRecurring: true, recurrenceMonths: 6 }),
  goal({ id: 42, name: 'Tokyo trip', targetAmount: 4000, earmarkedAmount: 900, cycleFundedKey: '2026-07', cycleFundedAmount: 650, targetDate: '2026-11-30' }),
  goal({ id: 43, name: 'Birthday present', targetAmount: 180, earmarkedAmount: 180, targetDate: '2026-09-02' }),
  goal({ id: 44, name: 'Road tax and insurance', fundingBucket: 'Essentials', targetAmount: 1450, earmarkedAmount: 600, targetDate: '2026-10-20', isRecurring: true }),
  goal({ id: 45, name: 'Backup camera', status: 'completed', targetAmount: 950, completedAmount: 899, completedAt: '2026-06-30T04:00:00.000Z' }),
]

const FORECAST_BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
const amounts = (Essentials: number, Growth: number, Stability: number, Rewards: number): ForecastBucketAmounts => ({ Essentials, Growth, Stability, Rewards })
const cents = (value: number) => Math.round(value * 100) / 100

/**
 * A forecast whose lines add up to its closings, the way the server builds one: rent and bills leave
 * Essentials early in the cycle, a one-off cost pushes it under zero once, and commitments grow.
 */
export function planForecast(): CashFlowForecast {
  const spans = [
    ['2026-08-02', '2026-08-27', 'Rest of this cycle'], ['2026-08-28', '2026-09-27', 'Sep 2026'], ['2026-09-28', '2026-10-27', 'Oct 2026'],
    ['2026-10-28', '2026-11-27', 'Nov 2026'], ['2026-11-28', '2026-12-27', 'Dec 2026'],
  ]
  let balance = amounts(2450.6, 5120, 4354.98, 1980.4)
  let owed = 351.77
  let putBackOn: string | null = null
  const cycles: ForecastCycle[] = spans.map(([start, end, label], index) => {
    const opening = balance
    const on = (day: number) => {
      const date = new Date(`${start}T00:00:00Z`)
      date.setUTCDate(date.getUTCDate() + day)
      return date.toISOString().slice(0, 10)
    }
    const lines: ForecastLine[] = []
    const add = (day: number, name: string, bucket: ForecastLine['bucket'], amount: number, kind: ForecastLine['kind'] = 'Bill', incomeGroup: string | null = null) =>
      lines.push({ date: on(day), label: name, bucket, amount, kind, sourceId: kind === 'Bill' ? `${name}:${on(day)}` : null, incomeGroup })
    if (index > 0) {
      add(0, 'Income', 'Essentials', 2750, 'Scenario', `income-${index}`)
      add(0, 'Income', 'Growth', 1375, 'Scenario', `income-${index}`)
      add(0, 'Income', 'Stability', 825, 'Scenario', `income-${index}`)
      add(0, 'Income', 'Rewards', 550, 'Scenario', `income-${index}`)
      add(0, 'Everyday spending', 'Essentials', -1100, 'Scenario')
    }
    add(6, 'Rent', 'Essentials', -1250)
    add(11, 'Electricity', 'Essentials', -168.4)
    add(17, 'Music and films', 'Rewards', -54.9)
    if (index === 3) add(14, 'Tooth crown', 'Essentials', -2100, 'Scenario')
    const closing = { ...opening }
    for (const line of lines) {
      closing[line.bucket!] = cents(closing[line.bucket!] + line.amount)
      if (line.bucket === 'Stability' && owed > 0) {
        owed = Math.max(0, owed - line.amount)
        if (owed === 0) putBackOn = line.date
      }
    }
    balance = closing
    const total = (sign: 1 | -1) => Object.fromEntries(FORECAST_BUCKETS.map(bucket =>
      [bucket, cents(lines.filter(line => line.bucket === bucket && line.amount * sign > 0).reduce((sum, line) => sum + Math.abs(line.amount), 0))])) as ForecastBucketAmounts
    return {
      start, end, label, isCurrent: index === 0, opening, closing, lines, moneyIn: total(1), moneyOut: total(-1),
      shortBuckets: closing.Essentials < 0 ? ['Essentials'] : [], stabilityTargetReached: false,
      committed: amounts(0, 0, 0, Math.min(4000, 1910 + index * 330)), stabilityOwed: owed,
    }
  })
  return {
    today: '2026-08-02', stabilityTarget: 10_000, skippedBills: [], incomeThisCycle: 5500,
    forecast: { cycles, incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: null, stabilityPutBackOn: putBackOn },
  }
}

const bucket = (id: string, name: string, remaining: number) =>
  ({ id, name, allocation: 0.25, target: 1_375, incomeAllocated: 1_375, budget: 1_375, netChange: 1_375, spent: 0, remaining })

/** Bucket balances matching the forecast's opening ones, so the two pages tell the same story. */
export const planCategories = [
  bucket('essentials', 'Essentials', 2450.6),
  bucket('growth', 'Growth', 5120),
  bucket('stability', 'Stability', 4354.98),
  bucket('rewards', 'Rewards', 1980.4),
  { id: 'salary', name: 'Salary', allocation: 0, target: 0, incomeAllocated: 0, budget: 0, netChange: 5_500, spent: 0, remaining: 5_500 },
]
